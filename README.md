# BroadbandStarless

**A PixInsight script that turns three R, G and B masters into a linear starless RGB image and a
linear star image, colour-calibrated with SPCC, plus an optional linear starless L.**
Pick the masters, press *Run*: the script combines the channels, removes the gradient, places a
preview on a clean patch of sky, neutralizes and calibrates the colours, then separates the stars.
The masters are never modified.

*Version française : [README.fr.md](README.fr.md)*

Built for the author's own workflow (masters from CommonCrop, then this script, then stretching and
star recombination). Sister script of NarrowbandStarless, which does the same job on SII, Ha and
OIII masters. Shared as is.

The script and its update repository are signed with my Certified PixInsight Developer identity,
`jps-34`.

## What it does

On a new RGB image built from the selected views:

1. **ChannelCombination** of R, G and B.
2. **ImageSolver**: plate solving, from the image metadata.
3. **SpectrophotometricFluxCalibration** and **MultiscaleGradientCorrection**: gradient correction with the
   MARS database.
4. **Sky background preview**: placed automatically, or taken from an existing preview of a master.
5. **BackgroundNeutralization** on that preview.
6. **BlurXTerminator**, *Correct Only*.
7. **SpectrophotometricColorCalibration**.
8. **BlurXTerminator**: deconvolution.
9. **StarXTerminator**: starless image and star image.
10. **NoiseXTerminator** (optional, off by default).
11. **Auto STF** (optional, on by default). Display only: pixels are not changed.

**Optional L.** When an L master is selected, it follows its own line (gradient correction, BlurXTerminator,
StarXTerminator, NoiseXTerminator) and gives a separate starless L, `StarlessL` by default, ready for LRGB
combination. In the *Pipeline* group each L step has its own checkbox; the tool settings are shared with the RGB.

Each tool is run on its own (no ProcessContainer), with the time of each step in the console and
*Pause/Abort* honoured between steps. Results are named `StarlessRGB` and `StarsLinear` by default
(editable). The gradient model, when shown, is named `Background_<result>`.

## Requirements

| Item | Version |
|---|---|
| PixInsight | 1.9.6 and later, up to date |
| MultiscaleGradientCorrection process | a version with automatic scale factors and edge correction (keep PixInsight up to date) |
| MARS database (`.xmars` files) | downloaded from the PixInsight website and set as the default files of the MultiscaleGradientCorrection process |
| BlurXTerminator, StarXTerminator, NoiseXTerminator | RC Astro, licensed separately |
| Gaia DR4/SP or DR3/SP catalog (local XPSD files) | required by the gradient correction and SPCC |
| Gaia DR4 or DR3 catalog (local XPSD files), or an internet connection | for ImageSolver; with the automatic catalog and only a local DR4/SP or DR3/SP database, ImageSolver uses it before going online |

Only the enabled tools need to be installed.

## Installation

### From the PixInsight update repository (recommended)

1. *Resources > Updates > Manage Repositories*, add
   `https://jps-34.github.io/BroadbandStarless/`
2. *Resources > Updates > Check for Updates*, then restart PixInsight.
3. The script appears under *Script > JPS > BroadbandStarless* (*Script > Utilities* up to 1.0.1).

The repository and the script are signed with the identity `jps-34`. If PixInsight reports an **unknown
code signing identity**, install the PixInsight update first (*Check for Updates*, restart), then check
for updates again.

### Manual

Download `scripts/BroadbandStarless.js`, then either run it with *Script > Execute Script File*, or
add its folder with *Script > Feature Scripts > Add* so it shows up in *Script > JPS*. Keep
`BroadbandStarless.xsgn` next to it, so that its signature is checked.

### MARS database (needed once)

The gradient correction compares your image with MARS, the reference sky survey of PixInsight. Without it
the script stops before running and tells you what is missing.

1. With your PixInsight account, download the MARS files (`.xmars`, about 2 GB in total) from the
   [PixInsight Software Distribution](https://pixinsight.com/dist/): the current data release, plus the
   additional `MARS-u` file if it is offered. More about the project: [MARS](https://pixinsight.com/mars/).
2. Keep them in a folder of your own, outside the PixInsight installation folder, which is replaced when
   PixInsight is reinstalled.
3. In PixInsight, open *Process > MultiscaleGradientCorrection*, click the wrench icon (preferences), add
   the `.xmars` files and confirm.
4. A local Gaia spectrophotometric database (DR4/SP or DR3/SP, the one SPCC uses) must be configured too, in
   the preferences of the *Gaia* process.

On a field without MARS reference data, the gradient step stops with a message: switch it off for that
field.

## Quick start

1. Open the three **linear monochrome masters with stars**, already cropped to the same area (for
   example `R_crop`, `G_crop`, `B_crop`). The script preselects views whose name contains R, G or B
   as a word (`R_crop`, `master_G`...). Optionally open the **L** master too: a view named with L as
   a word is preselected in the *L* row; pick *No View Selected* there to process no L.
2. Check the images in the *Images* group and the result names.
3. Tick the steps to run. In *Sky background*, keep *Automatic search* unless you already placed a
   preview on a master.
4. In advanced mode, *SpectrophotometricColorCalibration*: pick your *Red*, *Green* and *Blue
   filters*, the *L filter* when you use an L, and the *QE curve* of your camera, once; the choice is
   remembered. The gradient correction uses them too.
5. *Run*. Progress, the preview rectangle, the background statistics, the plate solving summary and
   the SPCC results are in the Process Console.

Settings are remembered between sessions. *Reset* (bottom left) restores the defaults and keeps the
selected images. Dragging the *New Instance* triangle to the workspace saves all settings and image
names in a process icon; double-clicking the icon reopens the dialog with them.

## Settings

The interface is in English or French (*Langue / Language* menu) and scrolls when advanced mode is
on. **The settings of the tools keep the names used by the tools themselves**, in both languages, so
they can be matched one to one.

*Advanced mode* shows:

| Group | Settings |
|---|---|
| Background preview + BackgroundNeutralization | Preview name, Square size (px, default 100), Check the square size, Border margin (%, default 2), Structure weight, Number of squares (default 4); Lower limit, Automatic Upper limit (Sigmas above the median, default 3) or Upper limit, Working mode, Automatic Target background (preview median) or Target background |
| ImageSolver | Solve even when already solved (on by default), Distortion correction |
| MultiscaleGradientCorrection | Gradient scale (default 1024), Structure separation, Model smoothness, Edge correction (on by default), Edge aggressiveness, Show gradient model |
| SpectrophotometricColorCalibration | Process icon, Red / Green / Blue filter, L filter (flux calibration), QE curve, Background neutralization, Region of interest = background preview, Generate graphs |
| BlurXTerminator | Sharpen Stars, Adjust Star Halos, Automatic PSF, PSF Diameter, Sharpen Nonstellar |
| StarXTerminator | Unscreen Stars |
| NoiseXTerminator | Intensity/color separation, Frequency separation, then only the settings used by that mode, Frequency scale, Detail, Iterations |
| Auto STF | Shadows clipping (default -2.80, in normalized MAD units), Target background (default 0.25) |

Notes:

* **Drizzle 2x masters.** Only when all your masters are already drizzle 2x: the stars are removed at 2x and the results have
  the dimensions of a normal master. Untick the option to keep the 2x size. The masters are recognized from their PixInsight
  history: an image rebuilt by another application is processed as a normal master.
* **Small stars.** The dialog shows the width of the stars. Under 2.5 pixels, a drizzle 2x master gives a cleaner star removal.
* **Second gradient pass.** Tick it when a slope remains visible in the sky background, and compare: it may also remove some
  very extended nebulosity or dust.
* **Square size.** When the background square is too large for the field, the script offers a smaller size. Without an
  answer within a minute, it keeps yours. *Check the square size* turns this off.
* **SPCC filters and sensor.** The lists come from `filters.xspd` in the PixInsight `library`
  folder (user or core installation). *(icon or default)* keeps the value of the chosen process
  icon, or the SPCC default. The white reference and the catalog always come from the icon or the
  defaults.
* **SPCC process icon.** Any SpectrophotometricColorCalibration icon on the workspace can serve as
  a settings source; the script only overrides the background neutralization block.
* **Gradient scale.** A smaller scale follows finer variations and may affect extended nebulosity; a
  larger one corrects only the widest gradients.
* **No MARS database.** The script stops before running and says what is missing. The gradient
  correction can be switched off for already flattened masters.
* StarXTerminator *Unscreen Stars* is meant for stretched images; RC Astro recommends not using it on
  linear data.

## License

Copyright (c) 2026 Jacques Pouyaud. Released under the
[GNU General Public License, version 3 or later](LICENSE) (GPL-3.0-or-later): you may use, study,
share and modify it; any distributed work that includes this code must be released under the same
licence, with its source code. Versions up to 1.0.0 were released under the MIT License, which
still applies to copies of those versions.

**Credit request.** If you reuse the method or the code of BroadbandStarless, in a script, an
application or a tutorial, please credit it by name with a link to this repository. This is a
request, not a licence condition; when the code itself is reused, the GPL already requires keeping
the copyright notice.

## Credits

*Code written by Claude (Anthropic), under the direction of Jacques Pouyaud, who defined the need,
tested it on his own data and validated the results.* The sky background search was inspired by the
FindBackground script of Franklin Marek (SetiAstro), reimplemented here so the pipeline needs no
other script.
