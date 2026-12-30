# Acoustic Technical Reference

This document describes the acoustic calculation models, algorithms, and physical justifications used in the CeilingSpeakerCalculator.
In addition to mathematical definitions, each section includes practical explanations designed to help non-expert planners and designers understand the real-world implications of the results.

---

## 1. Basic Sound Pressure Calculation (Point Source Model)
Speakers are defined as point sources in free space, and the Sound Pressure Level (SPL) is calculated based on the following formula:

$$SPL = Sensitivity + 10 \log_{10}(W) - 20 \log_{10}(D)$$

- **Sensitivity**: The baseline volume obtained at a distance of 1m when 1W of power is input (dB SPL / catalog specification).
- **W (Watts)**: Input power.
    - **High-Impedance Connection**: Uses the selected tap wattage.
    - **Low-Impedance Connection**: Uses the amplifier output power set per speaker (`lowZPower`). If unset, it falls back to the catalog's allowable power capacity as a default.
- **D (Meters)**: The 3D straight-line distance from the speaker to the listening point (Ear Level).

> [!TIP]
> **📢 Acoustic Guide for Beginners: Doubling Power Does Not Double Volume**
> - Doubling the power sent to a speaker only increases the volume by **3 dB** (which humans perceive as only a slight increase).
> - To make the volume sound **twice as loud (+10 dB)**, you need to increase the power **10-fold**.
> - Every time you double the distance from a speaker, the volume drops by **6 dB** (Inverse Square Law).

---

## 2. Directivity Attenuation Model
The attenuation of sound as the angle deviates from directly beneath the speaker (off-axis) is calculated using a **parabolic attenuation model**, which closely approximates industry standards.

### Ceiling-Mounted Speakers (Axisymmetric Directivity)
$$Attenuation(dB) = -6.0 \times \left(\frac{\theta}{\alpha/2}\right)^2$$

- **$\theta$**: The angle of deviation from the speaker's center axis (pointing straight down).
- **$\alpha$**: The nominal coverage angle (the angle at which the volume drops by -6 dB compared to directly below / catalog specification).

### Wall-Mounted & Surface-Mount Speakers (Asymmetric Directivity)
For speakers where the horizontal coverage angle ($H$) and vertical coverage angle ($V$ ) differ, the main radiation axis vector is broken down into a 3D horizontal deviation angle ($\theta_H$) and a vertical deviation angle ($\theta_V$). The attenuation for each axis is calculated individually and then combined.

$$Attenuation(dB) = \max\left(-30, \ -6.0 \times \left(\frac{\theta_H}{\alpha_H/2}\right)^2 - 6.0 \times \left(\frac{\theta_V}{\alpha_V/2}\right)^2\right)$$

- **$\theta_H$ / $\theta_V$**: The off-axis angles relative to the speaker's local horizontal and vertical axes.
- **$\alpha_H$ / $\alpha_V$**: The nominal horizontal and vertical coverage angles.

For box subwoofers, the stored horizontal, vertical and per-frequency coverage angles are not used; all are treated as 180° (with the Section 8 correction when DI is present). Stored values are not changed.

> [!TIP]
> **📢 Acoustic Guide for Beginners: High Frequencies Disappear as You Move Off-Axis**
> - Ceiling speakers are loudest directly underneath them. As you move outward, high-pitched sounds (the range responsible for speech clarity) weaken first.
> - With wall-mounted speakers, the sound decays differently depending on whether you move sideways (horizontal) or up and down (vertical). This tool accurately analyzes both axes for realistic simulation.

---

## 3. Dynamic Frequency Response Roll-off
Speakers cannot reproduce all frequencies at the same volume. This tool dynamically calculates the attenuation capability (slope) of each speaker using the `Freq Response (±3dB point)` and `Freq Range (-10dB point)` values from the specs, and applies it to the sound pressure at 1kHz and 4kHz.

### Slope Derivation Algorithm
1. **High-Frequency Side ($targetHz > res.max$)**: The tool calculates the frequency width (octaves) from the ±3dB point to the -10dB point. Based on a 7 dB attenuation over this interval, it dynamically derives and applies the high-frequency attenuation slope (dB/oct) as `7 / octaves`.
2. **Low-Frequency Side ($targetHz < res.min$)**: To simulate the physical cutoff characteristics of the speaker cabinet (e.g., 4th-order filter) and prevent overestimation, a steep **fixed slope of 24 dB/oct** is applied as a safety margin.

The probe's Response and Range use the published specifications of speakers whose direct sound reaches the probe. When only subwoofers reach it, the probe displays their published values. If high-frequency correction puts the upper limit below the lower limit, that field displays “N/A”.

> [!NOTE]
> **⚠️ Limitations of the Approximation Model**
> The roll-off calculations in this tool are based on a simplified cutoff slope interpolation. The steep 24 dB/oct slope on the low-frequency side makes bass leak predictions more realistic and safer, but actual performance can vary depending on the enclosure design and installation context. For precise verification, perform on-site acoustic measurements.

---

## 4. Combined Sound Pressure Calculation (Energy Addition)
When combining the sound pressure from multiple speakers operating simultaneously, calculations are based on the energy addition of non-coherent signals (signals like music or speech that do not simply double their waveform when overlapping).

$$Total SPL = 10 \log_{10} \left( \sum_{i=1}^{n} 10^{\frac{SPL_i}{10}} \right)$$

- **Handling Silence**: If there is no valid speaker sound pressure to calculate (e.g., no speakers placed, or all speakers blocked by obstructions), the combined SPL returns `-Infinity dB` (representing true silence) rather than `0 dB`. Consequently, the probe readout on the UI displays `"N/A"`.

> [!TIP]
> **📢 Acoustic Guide for Beginners: 80 dB + 80 dB Does Not Equal 160 dB**
> - Running two 80 dB speakers simultaneously does not make the room 160 dB (which is louder than a jet engine); it increases the volume to **83 dB**.
> - Adding two identical decibel (dB) levels increases the total by **+3 dB**. This is a fundamental rule of acoustic physics.

---

## 5. Design Considerations and Assumptions
- **Direct Sound Only**: This tool simulates only the "direct sound" that travels in a straight line from the speaker to the listener's ear. It does not include "reverberant sound (echo)" reflected from walls or ceilings.
- **Why Reverberation is Omitted**: Accounting for reflections (Room Gain) would increase the calculated SPL, but highly reverberant rooms degrade speech intelligibility (due to echoes). This tool uses **"the minimum sound pressure guaranteed under the worst conditions (high absorption, no echo)"** as a safety margin for design standards.

---

## 6. Fidelity (Clarity) Evaluation Algorithm
The Fidelity index is determined by the sound pressure difference (maximum roll-off attenuation) at the listening point between 1kHz (the baseline for speech) and both 2kHz (the core of clarity) and 4kHz (speech consonants and high frequencies).
Specifically, the evaluation uses the worst-case attenuation: `rollOff = Math.max(1kHz - 2kHz, 1kHz - 4kHz)`.
Even if both 1kHz and 4kHz are strong, this method correctly detects a "muffled" state (such as Muffled or Poor) if interference dips or crossover notches occur in the crucial 2kHz band.

> [!NOTE]
> **⚠️ Physical Limitations of the Fidelity Index**
> The Fidelity index in this tool is a simplified metric based solely on frequency response flatness (the differences of 2kHz and 4kHz from 1kHz). While it serves as a proxy for the standard **STI (Speech Transmission Index)**, it does not account for:
> *   **Room Reverberation (RT60)**: In environments with high echoes (long decay times), speech may be hard to understand even if the Fidelity displays "Good" or "Full".
> *   **Low-Frequency Noise Masking**: Excessive low-frequency ambient noise (e.g., HVAC hum, fans) degrades intelligibility, but this masking effect is not computed.

| Evaluation | rollOff (larger of 1kHz − 2kHz and 1kHz − 4kHz) | Auditory Quality Impression |
|---|---|---|
| **Full** | 0 to 3 dB | Extremely clear sound matching catalog specs. Speech and music sound natural. |
| **Good** | 3 to 6 dB | Sufficiently clear. Excellent for speech intelligibility. |
| **Muffled** | 6 to 10 dB | High frequencies are weakened; the sound feels slightly "muffled." |
| **Poor** | 10 to 15 dB | Consonants like "s," "t," and "k" become harder to distinguish. |
| **Very Poor** | 15 dB or more | Severely muffled sound. Speech is difficult to understand. |

> [!IMPORTANT]
> **⚠️ Obstruction and Zone Boundary Rules**:
> For both SPL probes and Fidelity calculations, only speakers located within the same zone (room) as the probe are included. This accounts for wall shielding (zone boundaries) and prevents sound from adjacent rooms from erroneously bleeding through.
> 
> **⚠️ Subwoofer Treatment**:
> Subwoofers are dedicated to low bass and do not reproduce high frequencies (4kHz). Therefore, in areas covered only by subwoofers, Fidelity displays `N/A (Sub Only)`, which represents physically correct behavior.

---

## 7. Ceiling Subwoofer Characteristics and DI Settings
The low frequencies handled by subwoofers behave omnidirectionally (spreading in all directions). However, when mounted in a ceiling, the space they radiate into is physically halved.

- **Free-Space Radiation (Suspended Speaker)**: Spreads in all directions. Directivity Index $DI = 0$.
- **Half-Space Radiation (Ceiling-Mounted Speaker)**: Spreads only into the front hemisphere. Directivity Index $DI \approx 3$.

Consequently, the default setting for ceiling-mounted subwoofers is set to **DI = 3**.

---

## 8. Beam Angle Correction using DI Values
When a speaker-specific DI (Directivity Index) is input in Pro Specs, the coverage angle (beam angle) is automatically adjusted:

### Ceiling Speakers
Using the inverse function of a spherical cap model, the coverage angle $\theta$ is derived from the DI value:

$$\theta = 2 \cdot \arccos\left(1 - \frac{2}{Q}\right), \quad Q = 10^{DI/10}$$

### Box/Surface-Mount Speakers
The coverage is adjusted based on the ratio between the target Q and a baseline Q derived from the industry approximation $Q \approx 32400 / (\theta_H \times \theta_V)$. To prevent bugs caused by extreme inputs, the correction ratio is capped between 0.3x and 2.0x.

---

## 9. Acoustic Shadow and Obstruction Simulation
To ensure calculation accuracy in non-rectangular spaces (such as L-shaped rooms or rooms with pillars), the tool performs raycasting (line-of-sight analysis) to detect "acoustic shadows."

### Calculation Logic
If a straight line connecting a speaker and a listening point intersects with the boundary edge (wall) of the zone polygon, the sound from that speaker is treated as completely blocked. That speaker's energy is excluded from the energy sum at that point.

*   **Limitations**: Sound diffraction (bending around corners) and wall transmission are not calculated. As a result, areas behind walls appear slightly darker (quieter) on the heatmaps than in real life. In practice, this serves as a safe design guide, indicating where additional speakers are needed.

---

## 10. Auto Layout Algorithm
Ceiling speakers are placed automatically on a grid. The layout patterns follow Yamaha's Commercial Installation Solutions Speaker Calculator (CISSCA).

### 10-1. Coverage Radius r
$r$ is the **radius on the listening plane at which the level is 6 dB below the on-axis (directly below) level** (the same definition as CISSCA's "coverage area"). The angle $\theta$ at which distance loss (inverse square law) plus directivity loss equals 6 dB is found by bisection, and $r = h \tan\theta$ ($h$ = mounting height - ear level).

$$20\log_{10}\frac{1}{\cos\theta} + 6\left(\frac{\theta}{\alpha/2}\right)^2 = 6$$

Because distance loss is included, $r$ is smaller than the radius obtained from the nominal half-angle. Yamaha states that the effective coverage angle is about 70-80% of the nominal angle; for a nominal 90 degree speaker this ratio is about 0.75. **This definition already yields the effective angle, so no separate 0.7-0.8 correction is applied.**

### 10-2. Grid Spacing
Let $s$ be the center-to-center distance of adjacent speakers within a row.

| Mode | $s$ | Source |
|---|---|---|
| 2.0x Edge-to-Edge | $4r$ | Yamaha (2.0 times the Edge-to-Edge spacing) |
| 1.4x Edge-to-Edge | $2.8r$ | Yamaha (1.4 times) |
| Edge-to-Edge | $2r$ | Yamaha (the -6 dB circles touch) |
| Maximum Overlap | $r$ | Yamaha (one -6 dB point meets the adjacent axis) |

For the staggered pattern the row pitch is $s\sqrt{3}/2$ (equilateral triangles) and odd rows are shifted by half a pitch.

> [!NOTE]
> **⚠️ Approximations and assumptions**: Yamaha's "Minimum Overlap" (a layout that removes the gaps) is not implemented because no spacing value is given. Overlap of the 6 dB circles is only a geometric guide; the actual level follows the energy addition of all speakers (Section 4). Check the SPL standard deviation and coverage shown after generation.

### 10-3. Count and Positions
1. Coordinates are rotated so that the axes align with the zone's longest edge (a rectangle stays axis-aligned).
2. For an axis of length $L$, the number of divisions is $n = \lceil L/s \rceil$ and the actual pitch is $L/n$. The pitch never exceeds the target spacing, so the guarantee of the chosen density is kept. Positions are half a pitch in from the wall (a quarter pitch for the staggered pattern).
3. Grid points outside the polygon, or closer to a wall than the minimum clearance ($\min(30\,\text{cm},\ \text{pitch}/4)$), are dropped.
4. Missing parts are filled by two supplementary passes.
    - **Pass A (missing cells)**: if part of the polygon remains inside a grid cell that was dropped (outside the wall or too close to it), one speaker is added at the valid point in that cell nearest its center (e.g. corners of an L-shaped room). A distance threshold for "uncovered" would wrongly add speakers at the corners of a staggered grid (up to about $0.87s$ from the nearest speaker), so only cells that were actually dropped are considered.
    - **Pass B (areas silenced by walls)**: in a concave polygon (L or U shaped), walls leave areas that no speaker can see. Sample points are taken on a grid and also 0.15 m inside every wall, so branches and corridors narrower than the grid step are still found. For any point with **no speaker within $1.5s$ that has a clear line of sight (wall occlusion included)**, one speaker is added at the nearest sample point that sees it and keeps clear of the walls. $1.5s$ is well above the distance a grid itself can leave (about $s$ at most), so nothing is added in a convex polygon.
5. A room too small for any grid point gets one speaker at the point farthest from the walls. The same input always gives the same result.
6. One run places at most 500 speakers; settings exceeding the limit return an error.

### 10-4. Layout Evaluation
After generation, the listening plane is divided into 25 cm cells and evaluated with the main calculation engine (including wall occlusion), and the **spatial standard deviation of SPL** and the **share of area inside the -6 dB circles (coverage)** are shown. As Yamaha describes, the wider the spacing the larger the deviation, and the more overlap the smaller (example for a 12 m x 20 m rectangle: 2.0x -> 1.4x -> Edge-to-Edge -> Maximum Overlap gives 2.8 -> 1.7 -> 1.1 -> 0.8 dB). Coverage counts areas hidden behind walls as not covered, and the share of area that no speaker reaches is reported separately. A cell crossed by a wall gets one sample for each connected region inside the room, weighted by the area of that region, so branches and corridors narrower than a cell count toward coverage, deviation and the silent share in proportion to their area. For large rooms or rooms with many vertices the cells are enlarged automatically so that the work stays under a budget (about 1.5 million points x speakers, and about 200 million when multiplied by the number of vertices). The larger the cells, the larger the error in coverage. If a shape is too complex for its areas to be computed within the budget, only the cell centers are used.

**Limitations**: only ceiling full-range speakers are supported. Layout is refused when the ceiling is less than 30 cm above ear level, because the 0.1 m distance floor of the SPL calculation would make the radius differ from its definition. Surface/box speakers (which need an aiming design) and subwoofers (180 degree directivity, so the coverage-radius idea does not apply) are excluded. The polygon gap filling is greedy and does not guarantee a minimal speaker count.
