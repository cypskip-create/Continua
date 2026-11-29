import { screeningService } from "../../services/screening/screeningService.js";
import { getQuery } from "../middleware/validateQuery.js";
export const screenerController = {
    async run(req, res) {
        const q = getQuery(req);
        const results = await screeningService.screen(q);
        res.json({ data: results });
    },
    async presets(_req, res) {
        res.json({ data: screeningService.listPresets() });
    },
};
