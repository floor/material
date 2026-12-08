import { withProgress } from "./features/progress.js";
import { composeButton } from "./compose.js";
const createButton = (config = {}) => composeButton(config, withProgress);
export default createButton;
