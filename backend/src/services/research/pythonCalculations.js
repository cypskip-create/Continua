import {observeDependency} from '../../monitoring/observability.js';
import {CalculationQueue} from './calculationQueue.js';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { env } from '../../config/index.js';
import { ApiError } from '../../api/middleware/errorHandler.js';

const calculations = new CalculationQueue();
const WORKER_SCRIPT = fileURLToPath(new URL('../../../python/engine_calculations.py', import.meta.url));
const WORKER_ENV = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    WINDIR: process.env.WINDIR,
    PYTHONUTF8: '1',
    OPENBLAS_NUM_THREADS: '1',
    OMP_NUM_THREADS: '1',
};
const HEAVY_ENGINE_OPS = new Set([
    'moomoo_indicator', 'mylang_formula', 'quant_signals', 'chart_patterns', 'technical_summary',
    'chip_distribution', 'capital_flow', 'dupont_analysis', 'operational_efficiency',
    'valuation_bands', 'moat_health', 'f10_bundle', 'market_signal_scanner',
    'visual_strategy', 'analyse_market',
]);

const MAX_IDLE_WORKERS = 2;
const IDLE_TTL_MS = 90_000;
let nextRequestId = 1;
const idleWorkers = [];
const activeWorkers = new Set();

function destroyWorker(worker) {
    if (worker.dead) return;
    worker.dead = true;
    clearTimeout(worker.idleTimer);
    activeWorkers.delete(worker);
    const idx = idleWorkers.indexOf(worker);
    if (idx >= 0) idleWorkers.splice(idx, 1);
    try { worker.child.kill('SIGKILL'); } catch { /* already exited */ }
}

function unrefWorker(worker) {
    worker.child.unref?.();
    worker.child.stdin?.unref?.();
    worker.child.stdout?.unref?.();
    worker.child.stderr?.unref?.();
}

function refWorker(worker) {
    worker.child.ref?.();
    worker.child.stdin?.ref?.();
    worker.child.stdout?.ref?.();
    worker.child.stderr?.ref?.();
}

function createWorker(pythonBin) {
    let child;
    try {
        child = spawn(pythonBin, [WORKER_SCRIPT, '--daemon'], {
            windowsHide: true,
            stdio: ['pipe', 'pipe', 'pipe'],
            env: WORKER_ENV,
        });
    } catch {
        return null;
    }
    const worker = {
        pythonBin,
        child,
        dead: false,
        idleTimer: null,
        current: null,
        chunks: [],
        bufferedBytes: 0,
        errTail: '',
    };
    child.on('error', () => {
        const cur = worker.current;
        worker.current = null;
        destroyWorker(worker);
        cur?.finish(new ApiError(503, 'Calculation worker is unavailable.'));
    });
    child.stdin.on('error', () => {
        const cur = worker.current;
        worker.current = null;
        destroyWorker(worker);
        cur?.finish(new ApiError(503, 'Calculation worker could not accept inputs.'));
    });
    child.stderr.on('data', (chunk) => {
        if (worker.errTail.length < 512) {
            worker.errTail += chunk.toString('utf8').slice(0, 512 - worker.errTail.length);
        }
    });
    child.stdout.on('data', (chunk) => {
        const cur = worker.current;
        if (!cur) {
            destroyWorker(worker);
            return;
        }
        worker.bufferedBytes += chunk.length;
        if (worker.bufferedBytes > cur.maxOutputBytes) {
            worker.current = null;
            destroyWorker(worker);
            cur.finish(new ApiError(503, 'Calculation output limit exceeded.'));
            return;
        }
        const nl = chunk.indexOf(0x0a);
        if (nl === -1) {
            worker.chunks.push(chunk);
            return;
        }
        worker.chunks.push(chunk.subarray(0, nl));
        const rawLine = Buffer.concat(worker.chunks).toString('utf8');
        worker.chunks = [];
        worker.bufferedBytes = 0;
        // Trailing unexpected bytes after newline indicate protocol desync -> recycle worker
        if (nl !== chunk.length - 1) {
            worker.current = null;
            destroyWorker(worker);
            cur.finish(new ApiError(503, 'Calculation returned an invalid result.'));
            return;
        }
        worker.current = null;
        try {
            const msg = JSON.parse(rawLine);
            if (msg.id !== cur.id) {
                destroyWorker(worker);
                cur.finish(new ApiError(503, 'Calculation returned an invalid result.'));
                return;
            }
            if (!msg.ok) {
                const err = new ApiError(503, 'Calculation worker could not complete this request.');
                if (typeof msg.error === 'string' && msg.error.trim()) err.workerDetail = msg.error.trim();
                cur.finish(err);
                return;
            }
            cur.finish(undefined, msg.result);
        } catch {
            destroyWorker(worker);
            cur.finish(new ApiError(503, 'Calculation returned an invalid result.'));
        }
    });
    child.on('close', () => {
        const cur = worker.current;
        worker.current = null;
        destroyWorker(worker);
        if (cur) {
            const err = new ApiError(503, 'Calculation worker could not complete this request.');
            if (worker.errTail.trim()) err.workerDetail = worker.errTail.trim();
            cur.finish(err);
        }
    });
    return worker;
}

function acquireWorker(pythonBin) {
    for (let i = idleWorkers.length - 1; i >= 0; i--) {
        const w = idleWorkers[i];
        if (!w.dead && w.pythonBin === pythonBin) {
            idleWorkers.splice(i, 1);
            clearTimeout(w.idleTimer);
            w.idleTimer = null;
            w.errTail = '';
            w.chunks = [];
            w.bufferedBytes = 0;
            activeWorkers.add(w);
            refWorker(w);
            return w;
        }
    }
    const fresh = createWorker(pythonBin);
    if (fresh) activeWorkers.add(fresh);
    return fresh;
}

function releaseWorker(worker) {
    if (!worker || worker.dead) return;
    activeWorkers.delete(worker);
    if (idleWorkers.length >= MAX_IDLE_WORKERS) {
        destroyWorker(worker);
        return;
    }
    unrefWorker(worker);
    worker.idleTimer = setTimeout(() => destroyWorker(worker), IDLE_TTL_MS);
    worker.idleTimer.unref?.();
    idleWorkers.push(worker);
}

process.once('exit', () => {
    for (const w of [...idleWorkers, ...activeWorkers]) destroyWorker(w);
});

export function pythonCalculation(operation, args) {
    const riskOperation = operation.startsWith('risk_') || operation === 'stock_risk' || operation === 'investment_research';
    const heavyOperation = riskOperation || HEAVY_ENGINE_OPS.has(operation);
    const id = nextRequestId++;
    const payload = JSON.stringify({ id, operation, args });
    if (Buffer.byteLength(payload) > (heavyOperation ? 2097152 : 131072)) {
        return Promise.reject(new ApiError(413, 'Calculation inputs are too large.'));
    }
    const pythonBin = env.ENGINE_PYTHON_BIN;
    return observeDependency('engine', () => calculations.run(() => new Promise((resolve, reject) => {
        const worker = acquireWorker(pythonBin);
        if (!worker) {
            reject(new ApiError(503, 'Calculation worker is unavailable.'));
            return;
        }
        let settled = false;
        const finish = (error, result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (!worker.dead) releaseWorker(worker);
            if (error) reject(error);
            else resolve(result);
        };
        const timer = setTimeout(() => {
            worker.current = null;
            destroyWorker(worker);
            finish(Object.assign(new ApiError(503, 'Calculation deadline exceeded.'), { code: 'ETIMEDOUT' }));
        }, heavyOperation ? 15000 : 8000);
        worker.current = {
            id,
            maxOutputBytes: heavyOperation ? 4194304 : 1048576,
            finish,
        };
        try {
            worker.child.stdin.write(payload + '\n');
        } catch {
            worker.current = null;
            destroyWorker(worker);
            finish(new ApiError(503, 'Calculation worker could not accept inputs.'));
        }
    }), { priority: riskOperation }));
}
export async function calculateWithRuntime(operation, args, node) {
    return env.ENGINE_CALCULATION_RUNTIME === 'python' ? pythonCalculation(operation, args) : node();
}
