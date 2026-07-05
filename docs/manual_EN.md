# CeilingSpeakerCalculator User Manual (English Version)

This manual provides step-by-step instructions for non-experts to input speaker specifications, layout equipment on floor plans, and design the optimal sound coverage and volume levels for any room.

---

## 1. Basic Project Settings
When you start the application, begin by setting up the basic parameters for the room you are designing.

*   **Project Name**: The name of your design project (e.g., "Cafe Design Plan"). This will be used as the default file name when saving.
*   **Ambient Noise (dB)**: The average background noise of the room. The louder the room, the louder your speakers need to be.
    *   *Note:* Please input the **average A-weighted sound level (dBA)** measured using a sound level meter or a smartphone app.
    *   **Quiet Office / Study**: 40 to 45 dB
    *   **Normal Conversation / Quiet Restaurant**: 50 to 55 dB
    *   **Busy Cafe / Retail Store**: 60 to 65 dB
    *   **Noisy Station / Factory / Large Store**: 70 dB or higher
*   **Ear Level (cm)**: The height of the listener's ears from the floor.
    *   **Mainly Seated (Offices, Cafes)**: 120 cm
    *   **Mainly Standing (Hallways, Exhibition Halls)**: 150 cm

---

## 2. Drawing and Scale Settings (Preparation)
Set up your background drawing (blueprint image) and adjust the scaling to place speakers at accurate distances.

### 2-1. Loading a Blueprint
1.  Click the **[Blueprint]** button in the upper right and select your floor plan image (JPG/PNG).
2.  The drawing will display in the center of the canvas.

### 2-2. Setting the Scale (Using the Ruler)
This is the **most critical step** to ensure simulation accuracy.
1.  Select the **[Ruler]** icon (the ruler symbol) in the top action bar.
2.  Drag a line across a segment of the blueprint where you know the actual distance (e.g., a "10m wall" or a "500cm counter").
3.  Enter the actual distance in **meters** (e.g., enter `10` for a 10m wall, or `5` for a 500cm counter) and click **[OK]**.
4.  The application will automatically calculate the pixels-per-meter ratio based on this line.

---

## 3. Placing Speakers and Designing Zones (Rooms)
Arrange equipment on the canvas and define the boundaries of your simulation.

### 3-1. Speaker Layout, Movement, and Deletion
*   **Place**: Drag and drop any speaker model from the left **"Speaker Library"** panel onto the canvas.
*   **Move**: Click on a placed speaker to select it (a yellow box will appear) and drag it to the desired position.
*   **Adjust**: Select a speaker to edit its "Mounting Height", "Tap Wattage", or "ON/OFF" status individually in the right-side panel.
*   **Delete**: Select a speaker and press the **[Delete]** or **[Backspace]** key on your keyboard, or click the **[Delete Speaker]** button in the right panel.
*   **Edit and Rename Library Entry**: Click the pencil or gear [Settings] icon next to the speaker in the library on the left panel to modify its specs. If you rename the "Model" and save, the old speaker file will be automatically cleaned up and deleted from the directory.
*   **Yellow Guide Lines on the Canvas**:
    *   **Yellow Solid Circle (Ceiling Speakers)**: Represents the **coverage area** of the speaker. It marks the boundary where the Sound Pressure Level (SPL) drops by **-6dB** relative to directly beneath the speaker. For ideal coverage, arrange them so that these circles overlap.
    *   **Yellow Dashed Line and Handle (Box Speakers)**: The dashed line represents the speaker's **pointing direction (center axis)**, and the yellow handle at the end represents the **aiming target**. Drag the target to adjust the speaker's orientation and downward tilt angle.

### 3-2. Managing Zones (Rooms/Areas)
Define the room boundaries for the acoustic simulation.
*   **Add**: Click the **[＋]** icon next to the "Zones" header in the right panel to add a new zone.
*   **Properties**: Select a zone name to edit its ceiling height and listener ear level in the right panel.
*   **Reshape**: Drag the corners (light blue circles) of the selected zone to stretch it or change it from a rectangle to a trapezoid.
*   **Add Vertices (For L-shaped or Complex Rooms)**: Click anywhere on the boundary line of the selected zone to create a new corner point. Drag it to shape L-shaped or indented walls.
*   **Delete Vertices**: Select a corner point (turns yellow) and press the **[Delete]** or **[Backspace]** key.
*   **Delete**: Select a zone and click **[Delete Zone]** in the right panel (note: all speakers inside that zone will also be deleted).

> [!NOTE]
> **🔊 Acoustic Shadowing & Zone Boundary Limitations**
> *   Sound does not pass through walls or bend around sharp corners. The system automatically computes the Line of Sight (LOS) from each speaker. Areas blocked by walls or pillars will be displayed as dark/silent regions.
> *   **Zone boundaries are treated as complete soundproofing walls.** If you divide a single large room into multiple zones for convenience, the sound pressure summation and acoustic interference from speakers in adjacent zones will not be reflected in the simulation.

---

## 4. Inputting Speaker Specs (Specification Sheets)
If you are registering a new speaker or editing an existing one, input specifications from the manufacturer's catalog:

| Input Field | Catalog Terminology | Meaning & Tips |
| :--- | :--- | :--- |
| **Sensitivity** | Sensitivity (1W/1m), Output SPL | The loudness of the speaker at 1m with 1 Watt of power (e.g., `89` dB). |
| **Taps** | Taps, Power Taps (70V/100V) | Wattage settings for high-impedance. Separate multiple values with commas (e.g., `30, 15, 7.5`). |
| **Program Power** | Continuous Program, Program Power | The maximum wattage when using the speaker in low-impedance (e.g., 8Ω). |
| **Broadband Coverage** | Nominal Coverage, Beamwidth (Avg.) | The angle at which sound disperses. Input horizontal (H) angles for box speakers. |
| **Response Min/Max** | Frequency Response (±3dB) | The range of pitches the speaker reproduces cleanly (e.g., `80` Hz to `16000` Hz). |
| **Range Min/Max** | Frequency Range (-10dB) | The absolute limits of the speaker's playback range (e.g., `60` Hz to `20000` Hz). |

> [!TIP]
> **🔌 Low-Z (Low Impedance) vs. High-Z (High Impedance)**
> *   **Low-Z (Low Impedance)**: Used for small rooms or homes with only a few speakers (1 to 4). Provides maximum audio quality.
> *   **High-Z (High Impedance)**: Used for larger commercial spaces (offices, malls) where dozens of speakers are chained in parallel over long distances.
> *   *Tip:* If the catalog specifies `70V` or `100V` values, the speaker supports High-Z.
> 
> [!NOTE]
> **🔊 Low-Frequency Roll-Off Simulation**
> *   For frequency bands below the speaker's physical playback limit (`Response Min`), sound pressure levels are computed with a **strict 24 dB/oct slope (4th-order filter attenuation)**.
> *   This prevents overestimating low-frequency coverage and ensures a realistic, conservative simulation outcome for your acoustic design.

---

## 5. Understanding Simulation Results
Click on a speaker or place the listener probe (yellow triangle marker) on the canvas to see metrics in the "Listener Point" panel:

### ① SPL (Sound Pressure Level) - Volume
*   **65 to 75 dB**: Ideal for background music (BGM) in retail shops or cafes.
*   **75 to 85 dB**: Ideal for paging announcements, voice broadcasts, or loud music.
*   **In Loud Rooms**: Aim for at least **15 dB louder** than the room's background noise (Ambient Noise).

### ② SNR (Signal-to-Noise Ratio) - Clarity over Noise
*   **+15 dB or more**: Excellent. Announcements are crystal clear and easy to understand.
*   **+10 to +15 dB**: Good. Acceptable for background music, but speech might be slightly harder to hear.
*   **Below +10 dB**: Poor. The speaker sound is drowned out. Increase the wattage (tap) or add more speakers.

### ③ Fidelity - Speech Crispness
Measures if high frequencies (essential for understanding words/consonants like *S*, *T*, *K*) drop off too much.
*   **Evaluation Update**: In addition to the conventional 1kHz vs 4kHz comparison, **2kHz band attenuation**—which is critical for speech intelligibility—is now evaluated. Fidelity drops if either the 2kHz or 4kHz band attenuates significantly relative to 1kHz.
*   **Full / Good (Green)**: Sound is bright, balanced, and clear.
*   **Muffled / Poor (Yellow to Red)**: Sound is muddy and lacks high/mid-high frequencies (detecting dip/crossover notches in the 2kHz band or attenuation in the 4kHz band).
*   **N/A (Sub Only)**: Displayed when only subwoofers cover the area. Subwoofers do not handle speech frequencies, which is normal.

> [!TIP]
> **💡 How to Fix Muffled Sound (Low Fidelity)**
> Sound naturally loses its high frequencies as you step away from the speaker axis (真下).
> 1.  Decrease the spacing between speakers (bring them closer).
> 2.  Use a **staggered layout** (triangular layout pattern) to fill in gaps.
> 3.  Slightly lower the mounting height of the speakers.

---

## 6. Adjusting the Color Map (Heatmap Range)
Use the "Heatmap Range" input fields on the right panel to customize the color map:

*   **Map is entirely Red**: The speakers are too loud, or the Range settings are too low. Increase the **Max** value (e.g., to 100 dB).
*   **Map is entirely Blue**: The speakers are too quiet, or the Range settings are too high. Decrease the **Min** value (e.g., to 50 dB).
*   *Tip:* Adjust the Min and Max so that you see a smooth color gradient from red to blue, showing where the loud and quiet zones are.

---

## 7. Saving and Printing Reports
*   **Save**: Saves your design (room layouts, speaker configurations, and blueprint data) as a **.json file** to your computer.
*   **Load**: Open a saved .json file to resume your project (automatically sanitizes and fills in default values if the file is corrupted or missing essential fields).
*   **Report**: Click **[Report]** in the upper right. It switches to a clean print view listing all equipment details and the heatmap. You can print it to paper or save it as a PDF.
