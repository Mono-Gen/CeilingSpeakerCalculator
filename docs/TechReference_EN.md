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
> The Fidelity index in this tool is a simplified metric based solely on frequency response flatness (the difference between 1kHz and 4kHz). While it serves as a proxy for the standard **STI (Speech Transmission Index)**, it does not account for:
> *   **Room Reverberation (RT60)**: In environments with high echoes (long decay times), speech may be hard to understand even if the Fidelity displays "Good" or "Full".
> *   **Low-Frequency Noise Masking**: Excessive low-frequency ambient noise (e.g., HVAC hum, fans) degrades intelligibility, but this masking effect is not computed.

| Evaluation | rollOff (1kHz − 4kHz difference) | Auditory Quality Impression |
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
