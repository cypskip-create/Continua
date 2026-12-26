import {observeDependency} from '../../monitoring/observability.js';
import {CalculationQueue} from './calculationQueue.js';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { env } from '../../config/index.js';
import { ApiError } from '../../api/middleware/errorHandler.js';
const calculations=new CalculationQueue();
const HEAVY_ENGINE_OPS = new Set([
    'moomoo_indicator', 'mylang_formula', 'quant_signals', 'chart_patterns', 'technical_summary',
    'chip_distribution', 'capital_flow', 'dupont_analysis', 'operational_efficiency',
    'valuation_bands', 'moat_health', 'f10_bundle', 'market_signal_scanner',
    'visual_strategy', 'analyse_market',
]);
export function pythonCalculation(operation, args) {
    const riskOperation=operation.startsWith('risk_')||operation==='stock_risk'||operation==='investment_research';
    const heavyOperation=riskOperation||HEAVY_ENGINE_OPS.has(operation);
    const payload = JSON.stringify({ operation, args });
    if (Buffer.byteLength(payload) > (heavyOperation ? 2097152 : 131072))
        return Promise.reject(new ApiError(413, 'Calculation inputs are too large.'));
    return observeDependency('engine',()=>calculations.run(()=>new Promise((resolve, reject) => {
        let child;
        try { child = spawn(env.ENGINE_PYTHON_BIN, [fileURLToPath(new URL('../../../python/engine_calculations.py', import.meta.url))], {
            windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
            // A calculator has no need for payment, database or provider secrets.
            env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, PYTHONUTF8: '1', OPENBLAS_NUM_THREADS:'1', OMP_NUM_THREADS:'1' },
        });
        } catch { reject(new ApiError(503,'Calculation worker is unavailable.')); return; }
        const chunks = [];
        const errChunks = [];
        let size = 0, errSize = 0, settled = false, failure;
        const finish = (error, result) => { if (settled)
            return; settled = true; clearTimeout(timer); if (error)
            reject(error);
        else
            resolve(result); };
        const stop = error => {failure ??= error; child.kill('SIGKILL');};
        const timer = setTimeout(() => stop(Object.assign(new ApiError(503, 'Calculation deadline exceeded.'),{code:'ETIMEDOUT'})), heavyOperation ? 15000 : 8000);
        child.on('error', () => finish(new ApiError(503, 'Calculation worker is unavailable.')));
        child.stdin.on('error', () => stop(new ApiError(503, 'Calculation worker could not accept inputs.')));
        child.stderr.on('data', (chunk) => {
            if (errSize < 512) {
                errChunks.push(chunk.subarray(0, 512 - errSize));
                errSize += Math.min(chunk.length, 512 - errSize);
            }
        });
        child.stdout.on('data', (chunk) => { size += chunk.length; if (size > (heavyOperation ? 4194304 : 1048576)) {
            stop(new ApiError(503, 'Calculation output limit exceeded.'));
        }
        else if (!failure)
            chunks.push(chunk); });
        child.on('close', code => { if (failure) return finish(failure);
        if (code !== 0) {
            const detail = Buffer.concat(errChunks).toString('utf8').trim();
            const err = new ApiError(503, 'Calculation worker could not complete this request.');
            if (detail) err.workerDetail = detail;
            return finish(err);
        } try {
            finish(undefined, JSON.parse(Buffer.concat(chunks).toString('utf8')));
        }
        catch {
            finish(new ApiError(503, 'Calculation returned an invalid result.'));
        } });
        child.stdin.end(payload);
    }),{priority:riskOperation}));
}
export async function calculateWithRuntime(operation, args, node) {
    return env.ENGINE_CALCULATION_RUNTIME === 'python' ? pythonCalculation(operation, args) : node();
}
