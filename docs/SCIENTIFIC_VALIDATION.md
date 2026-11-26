# GRAPHORA STUDIO — Scientific Validation Specification

## 1. Core Principles

- **Zero Fabricated Results:** Every displayed statistic, fit parameter, residual, peak property, FFT bin, and beam waist comes directly from mathematical computation on actual user data.
- **Explicit Assumptions & Error Propagation:** Methods document units, sampling requirements, degrees of freedom, and limitations. Unsupported operations (e.g., `log10(x <= 0)`, FFT on non-uniform sampling without resampling, t-test with $n < 2$) return structured errors or warnings rather than silently dropping or altering source values.
- **Non-Destructive Computing:** Source worksheets remain untouched unless explicitly edited by the user; transforms and fits output derived columns/datasets and log provenance to Analysis History.

## 2. Numerical Methods & Validation Targets

| Domain | Numerical Method | Validation Reference & Acceptance Tolerance |
|---|---|---|
| Descriptive Stats | Sample variance ($ddof=1$), population ($ddof=0$ optional), quartiles (linear/R-7), Fisher-Pearson skewness, Fisher kurtosis | Cross-checked against `scipy.stats` and NIST StRD datasets; relative error $< 10^{-10}$ |
| Linear & Polynomial Regression |QR / SVD least squares (`numpy.linalg.lstsq` / `scipy.stats.linregress`) | Exact match to NIST Norris/Pontius reference coefficients ($< 10^{-9}$) |
| Nonlinear Curve Fitting | `scipy.optimize.curve_fit` (`trf` with bounds, `lm` unbounded) + Jacobian covariance $\sqrt{\text{diag}(\text{pcov})}$ | Parameter estimates & $1\sigma$ standard errors verified against synthetic noisy & noiseless analytical curves + NIST Nonlinear datasets |
| Custom Equation Parsing | `sympy.parsing.sympy_parser` restricted AST -> vectorized NumPy evaluation (blocks arbitrary Python code execution) | Tested on user expressions, invalid syntax rejection, parameter inference |
| Peak Analysis | `scipy.signal.find_peaks` + prominence/distance/height thresholds + `peak_widths` FWHM + baseline subtraction (linear/ALS/rolling) + trapezoidal integration | Verified against synthetic sum-of-Gaussians/Lorentzians: peak centers $\pm 1$ sample, FWHM & area within $< 1\%$ on clean signals |
| Calculus & Smoothing | Savitzky-Golay (`scipy.signal.savgol_filter`), central finite differences on non-uniform grids (`numpy.gradient`), `scipy.integrate.cumulative_trapezoid` & `trapezoid` | Verified on $f(x)=\sin(x)$ and $f(x)=x^3$; exact integrals for polynomials up to degree 1 under trapezoid and exact derivatives under cubic SavGol |
| FFT & Spectral | `scipy.fft.rfft` with energy/amplitude-coherent scaling after optional mean-detrending & windowing (Hann, Hamming, Blackman, Kaiser, Rectangular) | Pure tone $A\sin(2\pi f_0 t)$ recovers exact frequency $f_0$ and amplitude $A$ within window-gain tolerance ($< 10^{-6}$ on coherent bin) |
| Inferential Statistics | `scipy.stats`: `ttest_1samp`, `ttest_ind` (Welch default + Student option), `ttest_rel`, `f_oneway`, `chisquare`/`chi2_contingency`, `mannwhitneyu`, `wilcoxon`, `shapiro`, `pearsonr`, `spearmanr`, `probplot` | Cross-checked against textbook worked examples ($p$-values and $t/F/\chi^2$ statistics to $< 10^{-8}$) |
| Knife-Edge Laser Beam | Total power $P(x) = P_0 + \frac{P_{\max}}{2}\left[1 \pm \operatorname{erf}\left(\frac{\sqrt{2}(x - x_0)}{w}\right)\right]$ or spatial derivative $|dP/dx|$ Gaussian fit $A\exp\left(-2\frac{(x-x_0)^2}{w^2}\right)$ | Verified on exact `erf` and derivative profiles: recovers $w$ ($1/e^2$ radius), $\text{FWHM} = w\sqrt{2\ln 2}$, and center $x_0$ to $< 10^{-4}$ |
| Matrix & Contour | `numpy` 2D arrays + `contourpy` marching squares isolines | Verified isoline coordinates on paraboloid $z = x^2 + y^2$ |
| Image ROI | `pillow` decoded arrays + calibrated pixel-to-physical unit scale + bilinear line interpolation + mask ROI stats | Verified pixel counts, mean/min/max/integrated intensity on synthetic calibrated gradient/circle test images |

## 3. Documented Limitations & Edge Cases

- Custom equation fitting uses finite-difference or bounded TRF optimization and depends on reasonable initial parameter guesses when multi-modal local minima exist (auto-estimator provided for standard models).
- FFT assumes uniform sampling spacing $\Delta t$; if input $X$ spacing varies by $> 1\%$, the engine warns and offers explicit uniform resampling before computing FFT rather than fabricating frequency bins.
