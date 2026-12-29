# Changelog

## 1.5.0 (2026-12-29)
* Gradient correction: SpectrophotometricFluxCalibration and MultiscaleGradientCorrection with the MARS database
  replace GraXpert, on the RGB image and on the L. New requirements: a MARS database set as the default files of
  MultiscaleGradientCorrection, and a local Gaia DR4/SP or DR3/SP database.
* ImageSolver now runs right after ChannelCombination, and also on the L line: the gradient correction needs a plate solution.
* New *L filter* setting for the flux calibration of the L; the R, G, B filters and the sensor are those of SPCC.
* PixInsight 1.9.6 or later, up to date, is required.
* Signed with my CPD identity `jps-34` (script and update repository). ImageSolver is called through its signed
  library, so its updates do not invalidate the signature.
* Settings and process icons of earlier versions are read: a gradient step switched off stays off.

## 1.4.1 (2026-12-24)
* ImageSolver: with the automatic catalog and no usable local Gaia DR4 or DR3 database, a local Gaia DR4/SP or DR3/SP
  database (installed for SPCC) is used before the online catalog.

## 1.4.0 (not published separately)
* Several background squares: *Number of squares* (4 by default) gives the next best separate squares their own
  previews (`Background_2`...) and FITS keywords (`BGSQ1`...), with their medians and R-G, B-G offsets in the console.
  The best one stays the BackgroundNeutralization and SPCC reference.
* With an L master, the squares are searched on the starless L at the end of its line (*Search the squares on the L*,
  on by default): the L line runs first and the RGB line reuses its squares. Both starless images carry the previews and the keywords.

## 1.3.0 (2026-12-12)
* NoiseXTerminator (RGB and L) runs on the image surrounded by a 32-pixel mirror margin, removed afterwards. The
  outermost rows and columns no longer get colour noise. Image size and pixel registration are unchanged.

## 1.2.0 (2026-12-08)
* The *Pipeline* group has two columns, **RGB** and **L**. Each step of the L line has its own checkbox (GraXpert,
  BlurXTerminator, StarXTerminator, NoiseXTerminator), all checked by default and active only when an L image is
  selected. The RGB and L steps can now be switched independently (for example BlurXTerminator off for the RGB and on
  for the L); the tool settings stay shared. The RGB NoiseXTerminator checkbox is labelled *NoiseXTerminator* again,
  under the *RGB* column.

## 1.1.0 (2026-12-08)
* Optional **L** master (new *L* row in *Images*). The L follows its own linear line on a copy, once
  the RGB image is finished: GraXpert, BlurXTerminator (sharpening), StarXTerminator (starless only:
  the stars of the final image come from the RGB star image) and NoiseXTerminator, then the auto STF.
  No background neutralization, no BlurXTerminator *Correct Only*, no plate solving and no color
  calibration: those are color steps. GraXpert and BlurXTerminator use the same settings as the RGB
  line; NoiseXTerminator uses the settings of its group (intensity values when color separation is
  on, since it does not apply to a monochrome image) and has its own *NoiseXTerminator (L)*
  checkbox, checked by default. Result: `StarlessL` (editable). The L must be monochrome and have
  the same dimensions as R, G and B. With no L selected, the script behaves as 1.0.5.
* The RGB NoiseXTerminator checkbox of the *Pipeline* group is now labelled *NoiseXTerminator (RGB)*.

## 1.0.5 (2026-11-14)
* Dialog: the scrolled area holding the settings (Images, Pipeline, Sky background, GraXpert and the
  advanced groups) was painted with the theme's dark base colour, which made the group titles and labels
  hard to read. It now takes the dialog's own background colour. No change to the processing.

## 1.0.4 (2026-10-30)
* Return no longer runs a button of the dialog: PixInsight 1.9.6 activates the first button of a dialog
  when Return is pressed in an edit box, which could start a run or reset the settings.

## 1.0.3 (2026-10-30)
* Deprecated `coreLibDirPath` and `coreDirPath` replaced by `CoreApplication.libDirPath` and
  `CoreApplication.dirPath`: no more deprecation warning on the console. No change to the behaviour.

## 1.0.2 (2026-10-27)
* Menu: the script moves from *Script > Utilities* to *Script > JPS*, the folder that groups
  the PixInsight scripts of Jacques Pouyaud. No change to the behaviour.

## 1.0.1 (2026-10-27)
* Licence changed from MIT to the GNU General Public License, version 3 or later
  (GPL-3.0-or-later). Versions up to 1.0.0 remain available under the MIT License. No change to
  the script's behaviour.
* README: credit request for reuse of the method or the code.

## 1.0.0 (2026-10-19)
* First release.
* R, G and B view selection, preselected from the view names; two editable result names
  (`StarlessRGB`, `StarsLinear`). The source masters are never modified.
* Pipeline run tool by tool, without ProcessContainer: ChannelCombination, GraXpert (AI background
  extraction, Replace image forced on), automatic sky background preview, BackgroundNeutralization,
  BlurXTerminator (Correct Only), ImageSolver (engine API, no dialog), SpectrophotometricColorCalibration,
  BlurXTerminator, StarXTerminator (starless + star image), optional NoiseXTerminator. Timing per
  step, abort between steps.
* Sky background preview: automatic search of the darkest flat square (coarse grid then refinement,
  median level, dispersion and mean/median gap penalized), or an existing preview of one of the
  masters. The preview is the BackgroundNeutralization reference and the SPCC region of interest.
* BackgroundNeutralization: Upper limit from the preview statistics (median + k sigma, sigma from the
  MAD, largest channel limit kept, k = 3 by default), console report of the percentage of preview
  pixels kept per channel; Working mode selectable, Target background mode by default with the preview
  median as target (automatic) or a typed value.
* SPCC: filters and sensor QE curve picked from the PixInsight filter database (`filters.xspd`,
  user or core `library` folder), or taken from a SPCC process icon of the workspace; background
  neutralization on the preview rectangle.
* Auto STF at the end of the pipeline (on by default): linked automatic screen stretch on the starless
  image and the background model; the star image receives the starless STF. Display only.
* Advanced mode with the main settings of each tool, named exactly as in the tools; scrollable dialog.
* English or French interface, settings remembered between sessions, Reset button, process icon
  support (New Instance).
* PixInsight 1.9.5 and later (V8, ImageSolver 6.5).
