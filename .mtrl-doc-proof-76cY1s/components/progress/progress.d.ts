import { ProgressConfig, ProgressComponent } from "./types.js";
/**
 * Creates a new Progress component using canvas rendering A wavy indicator reads five custom properties, named as the loading indicator's `--mtrl-loading-indicator-size`: `--mtrl-progress-wave-wavelength` (the determinate wavelength, 40px linear, 15px circular at 40px and growing with the size), `--mtrl-progress-wave-indeterminate-wavelength` (20px, linear only; the circular indicator keeps one wavelength), `--mtrl-progress-wave-amplitude` (the crest height, 3px linear at every thickness, 1.6px circular at 40px and growing with the size), `--mtrl-progress-wave-speed` (in wavelengths per second, 1) and `--mtrl-progress-wave-power` (the wave shape, a sine raised to this power: 0.8; lower rounds the crests, 1 is a plain sine, higher sharpens them).
 * @param config
 */
declare const createProgress: (config?: ProgressConfig) => ProgressComponent;
export default createProgress;
