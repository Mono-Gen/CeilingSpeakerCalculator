# CeilingSpeakerCalculator User Manual (English Version)

This manual provides step-by-step instructions for non-experts to input speaker specifications, layout equipment on floor plans, and design the optimal sound coverage and volume levels for any room.

> [!NOTE]
> **🌐 Display Language (Japanese / English)**
> *   Use the button at the bottom of the far-left column to switch. It reads **[日本語]** while the app is in English, and **[EN]** while it is in Japanese.
> *   At first the app follows the language of your environment (English for anything other than Japanese). Once you switch, that language is used the next time as well.
> *   The screen, messages, confirmations, text on the drawing and the printed report all switch. Switching does not change your project.
> *   Names stored in the project, such as models and zones, are not translated. The initial names of new items (such as `Zone 1`) are in English in both languages. Buttons such as "OK" in confirmation boxes follow the language of Windows.

---

## 1. Basic Project Settings
When you start the application, begin by setting up the basic parameters for the room you are designing.

*   **Project Name**: The name of your design project (e.g., "Cafe Design Plan"). It is used as the heading of the report (the file name is chosen separately when you save).
*   **Ambient Noise (dB)**: The average background noise of the room. The louder the room, the louder your speakers need to be.
    *   *Note:* Please input the **average A-weighted sound level (dBA)** measured using a sound level meter or a smartphone app.
    *   **Quiet Office / Study**: 40 to 45 dB
    *   **Normal Conversation / Quiet Restaurant**: 50 to 55 dB
    *   **Busy Cafe / Retail Store**: 60 to 65 dB
    *   **Noisy Station / Factory / Large Store**: 70 dB or higher
*   **Ear Level (cm)**: The height of the listener's ears from the floor. Set it for each zone (room) under "Zone Properties" in the left panel (shown when no speaker is selected).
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
1.  Select the ruler icon (**Calibrate Scale**) in the top action bar.
2.  Drag a line across a segment of the blueprint where you know the actual distance (e.g., a "10m wall" or a "500cm counter").
3.  Enter the actual distance in **centimeters** (e.g., enter `1000` for a 10m wall, or `500` for a 500cm counter) and click **[OK]**.
4.  The application will automatically calculate the pixels-per-meter ratio based on this line.

---

## 3. Placing Speakers and Designing Zones (Rooms)
Arrange equipment on the canvas and define the boundaries of your simulation.

### 3-1. Speaker Layout, Movement, and Deletion
*   **Place**: Drag and drop any speaker model from the left **"Speaker Library"** panel onto the canvas.
*   **Move**: Click a placed speaker to select it, then drag it to move it. The icon turns white when you select a speaker that is ON. An OFF speaker's icon stays gray.
*   **Adjust**: Select a speaker to change its own settings under "Selected Speaker" in the left panel.
    *   **Connection Mode**: Choose **High-Z** or **Low-Z**. You cannot switch if the model supports only one of them.
    *   **Tap (W)**: In High-Z, choose the wattage.
    *   **Amplifier Output Power (W)**: In Low-Z, enter the wattage sent by the amplifier. It starts at the model's "Program (W)" value.
    *   **Mounting Height (cm)**: Leave it blank to follow the zone's "Ceiling Height (cm)". To set an individual height, enter a value below the ceiling height. The app keeps that value and uses the ceiling height if the ceiling is later lowered below it.
    *   **Speaker Status**: Switch **ON / OFF**. A speaker that is OFF is not included in the calculation.
*   **Delete**: Select a speaker and press the **[Delete]** or **[Backspace]** key on your keyboard, or click the **[Delete Speaker]** button in the left panel.
*   **Edit and Rename Library Entry**: Click **[Manage]** in the library on the left panel, then the gear icon next to the speaker, to modify its specs. If you rename the "Model Name" and save, the new file is saved first and the old one is then deleted; speakers already placed in the open project follow the new name. A name already used by another speaker is refused.
*   **Guide Lines on the Canvas**:
    *   **Yellow Solid Circle (Ceiling Speakers)**: Represents the **coverage area** of the speaker. It marks the boundary where the Sound Pressure Level (SPL) drops by **-6dB** relative to directly beneath the speaker. For ideal coverage, arrange them so that these circles overlap. The circle is only a guide: parts outside the walls are cut off, but it does not show sound blocked by walls. Check the heatmap to see where sound reaches. No circle is shown for subwoofers or speakers that are OFF.
    *   **Dashed Lines and Yellow Handle (Box Speakers)**: Shown when the speaker is selected. The yellow dashed line is the **pointing direction (center axis)**, and the yellow handle at its end is the **aiming target**. Drag the target to change the direction and downward tilt. The faint white dashed lines on both sides are a **guide to the horizontal coverage angle**. They use the same angle as the calculation, including corrections for frequency and per-band DI.

### 3-2. Managing Zones (Rooms/Areas)
Define the room boundaries for the acoustic simulation.
*   **Add**: Click the **[＋]** icon next to the "Zones" header in the left panel to add a new zone.
*   **Properties**: Select a zone name to edit its ceiling height and listener ear level in the left panel.
*   **Reshape**: Drag the corners (light blue circles) of the selected zone to stretch it or change it from a rectangle to a trapezoid.
*   **Add Vertices (For L-shaped or Complex Rooms)**: Click anywhere on the boundary line of the selected zone to create a new corner point. Drag it to shape L-shaped or indented walls.
*   **Delete Vertices**: Select a corner point (turns yellow) and press the **[Delete]** or **[Backspace]** key. A zone cannot have fewer than 3 corner points.
*   **Delete**: Select a zone and click **[Delete Zone]** in the left panel (note: all speakers inside that zone will also be deleted). The last remaining zone cannot be deleted.

> [!NOTE]
> **🔊 Acoustic Shadowing & Zone Boundary Limitations**
> *   Sound does not pass through walls or bend around sharp corners. The system automatically computes the Line of Sight (LOS) from each speaker. Areas blocked by walls or pillars will be displayed as dark/silent regions.
> *   **Zone boundaries are treated as complete soundproofing walls.** If you divide a single large room into multiple zones for convenience, the sound pressure summation and acoustic interference from speakers in adjacent zones will not be reflected in the simulation.

### 3-3. Auto Layout
With a zone selected (and no speaker selected), an **Auto Layout** group appears at the bottom of the sidebar. It places ceiling speakers automatically to fit the room shape, including L-shaped and other polygonal zones.

| Item | Description |
| :--- | :--- |
| **Speaker Model** | The model to place. Only ceiling full-range speakers can be chosen (surface/box speakers and subwoofers are not supported). |
| **Density** | How far apart the speakers are. See the table below. |
| **Basic Pattern** | **Square** grid, or **Staggered** (every other row is shifted by half a pitch; for the same density this can need fewer speakers). |
| **Also replace manually placed speakers** | When off (default), **regenerating replaces only the previously auto-placed speakers** and keeps the ones you placed by hand. When on, manually placed speakers in this zone are replaced too. |
| **Generate Layout / Clear Auto Layout** | Place speakers / remove only the auto-placed ones. |

**How Density works** (spacing is a multiple of the radius **r** at which the level at the listening plane is 6 dB below the on-axis level; this is the same radius as the yellow coverage circle on the canvas)

| Density | Spacing | Suited for |
| :--- | :--- | :--- |
| 2.0x Edge-to-Edge | 4.0 r | Fewest speakers; the level varies noticeably (BGM) |
| 1.4x Edge-to-Edge | 2.8 r | Fewer speakers than Edge-to-Edge (BGM) |
| **Edge-to-Edge** | 2.0 r | The -6 dB areas of adjacent speakers touch; the standard layout |
| Maximum Overlap | 1.0 r | One speaker's -6 dB point meets the adjacent speaker's axis; more speakers, but the highest and most even level (speech) |

> [!NOTE]
> *   After placement, a message shows the speaker count, spacing, coverage and SPL spread (sigma). A smaller sigma means more even sound. Coverage is a share of the room's floor area, and narrow branches and corridors count in proportion to their area.
> *   Generated speakers behave like any other: drag them to fine-tune or delete them.
> *   Yamaha's materials also list "Minimum Overlap" (a layout that removes the gaps), but they give no spacing value, so this tool does not offer it. To avoid gaps, use Maximum Overlap or adjust manually after generation.
> *   A minimum clearance (up to 30 cm) is kept from the walls. If the room is too small for even one grid point, one speaker is placed at the point farthest from the walls. In L-shaped or U-shaped rooms, speakers are added to any area that walls would leave without sound.
> *   Layout is refused when the ceiling is less than 30 cm above ear level.
> *   The layout patterns follow those of Yamaha's Commercial Installation Solutions Speaker Calculator (CISSCA).

### 3-4. Undo / Redo and the Unsaved Indicator
*   **Undo: `Ctrl + Z`** (`Cmd + Z` on macOS) / **Redo: `Ctrl + Y` or `Ctrl + Shift + Z`**. The **↶ ↷** buttons at the top of the screen do the same (they are dimmed when there is nothing to undo or redo).
*   This covers placing, moving and deleting speakers and zones, project settings, and auto layout. **A continuous drag, or continuous typing in a number field, is undone as a single step.** Up to 100 steps are kept.
*   **Not included**: zooming/panning the view and changes to the speaker library are not in the history.
*   **Closing the window**: If there are unsaved changes, the app asks before closing.
*   While the cursor is in an input field, `Ctrl + Z` undoes the text in that field instead.
*   When there are unsaved changes, **"● Unsaved"** is shown at the top of the screen. It disappears after saving, and also when you undo back to the saved state. Using "New" or "Load" with unsaved changes asks for confirmation.
*   Opening another project or creating a new one clears the history.

---

## 4. Inputting Speaker Specs (Specification Sheets)
If you are registering a new speaker or editing an existing one, input specifications from the manufacturer's catalog:

| Input Field | Catalog Terminology | Meaning & Tips |
| :--- | :--- | :--- |
| **Sensitivity** | Sensitivity (1W/1m), Output SPL | The loudness of the speaker at 1m with 1 Watt of power (e.g., `89` dB). |
| **Taps** | Taps, Power Taps (70V/100V) | Wattage settings for high-impedance. Separate multiple values with commas (e.g., `30, 15, 7.5`). |
| **Program** | Continuous Program, Program Power | The maximum wattage when using the speaker in low-impedance (e.g., 8Ω). |
| **Coverage Angles** | Nominal Coverage, Beamwidth (Avg.) | The angle at which sound disperses. What you enter depends on the form factor (see below). |
| **Response Min/Max** | Frequency Response (±3dB) | The range of pitches the speaker reproduces cleanly (e.g., `80` Hz to `16000` Hz). |
| **Range Min/Max** | Frequency Range (-10dB) | The absolute limits of the speaker's playback range (e.g., `60` Hz to `20000` Hz). |

**Entering coverage angles (depends on the form factor)**
*   **Box speakers (Surface/Box Speaker)**: Enter both **Horizontal (H)** and **Vertical (V)**.
*   **Ceiling speakers**: Enter **Broadband (Avg.)** (e.g., `120` °). **4kHz (Strict / Auto)** is filled in with 0.75 times the broadband value (rounded to a whole number). If the catalog gives a 4kHz value, you can type it instead (the label changes to "Manual").
*   **Subwoofers**: There is no coverage angle input field. Both ceiling and box types are calculated from 180° (models with per-band DI are corrected). For box types, the horizontal and vertical values entered earlier are kept and used again if you switch back to full-range.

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
Click the listener probe (yellow triangle marker) on the canvas to see metrics in the "Listener Point" panel:

When no sound reaches the probe, every item shows **"N/A"** (SPL and SNR show "N/A dB"). This happens, for example, when there are no speakers, all are OFF, or walls block them. Response and Range can also show "N/A" on their own when they cannot be calculated.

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
*   **Muffled / Poor / Very Poor (Yellow to Red)**: Sound is muddy and lacks high/mid-high frequencies (detecting dip/crossover notches in the 2kHz band or attenuation in the 4kHz band).
*   **N/A (Sub Only)**: Displayed when only subwoofers cover the area. Subwoofers do not handle speech frequencies, which is normal.

> [!TIP]
> **💡 How to Fix Muffled Sound (Low Fidelity)**
> Sound naturally loses its high frequencies as you step away from the speaker axis (directly below it).
> 1.  Decrease the spacing between speakers (bring them closer).
> 2.  Use a **staggered layout** (triangular layout pattern) to fill in gaps.
> 3.  Slightly lower the mounting height of the speakers.

### ④ Response / Range
A guide to how high and low a sound the speakers reaching the probe can produce.
*   **Response**: The frequency range that is reproduced cleanly (±3dB).
*   **Range**: A wider range that is still reproduced, but weaker (-10dB).
*   Both are based on the values registered for the model (standard values are used if a model has none). Where high sounds are weakened, the upper limit goes down.

---

## 6. Adjusting the Color Map (Heatmap Range)
Under "Simulation Settings" in the left panel you can change what the drawing shows.
*   **Target Frequency**: Which pitch to calculate (Broadband (Avg), 1 kHz, 2 kHz, 4 kHz (Strict)). It applies to the heatmap, the yellow circles of ceiling speakers and Auto Layout. The numbers in the Listener Point panel do not change.
*   **Display Mode**: Whether the heatmap colors show **SPL** (loudness) or **SNR** (margin over noise).
*   **Show Heatmap**: Turns the colors **ON / OFF**.
*   **Grid Resolution (cm)**: Moving the slider left makes the cells finer and the screen slower (10 to 100 cm). Corner points of rooms also snap to this spacing when you move them.

Use the "SPL Range" and "SNR Range" input fields on the left panel to customize the color map:

*   **Map is entirely Red**: The speakers are too loud, or the Range settings are too low. Increase the **Max** value (e.g., to 100 dB).
*   **Map is entirely Blue**: The speakers are too quiet, or the Range settings are too high. Decrease the **Min** value (e.g., to 50 dB).
*   *Tip:* Adjust the Min and Max so that you see a smooth color gradient from red to blue, showing where the loud and quiet zones are.
*   **Large areas**: For very large rooms or many speakers, the heatmap automatically uses a coarser grid so the app stays responsive. The grid size in use is shown at the lower right. Your Grid Resolution setting is not changed, and printed reports use a finer grid than the screen.

---

## 7. Saving and Printing Reports
*   **Save**: Saves your design (room layouts and speaker configurations) as a **.json file** to your computer. The button reads **[Save...]** at first and **[Save]** once the file location is set. For a blueprint you selected, the file does not contain the image itself, only a reference to the image file (an older file with the image embedded keeps it). You can also press **`Ctrl + S`** (`Cmd + S` on macOS); it does not work while you are using an input field or a drop-down list.
*   **Load**: Open a saved .json file to resume your project. If the JSON format is broken, the app shows a load error. If you select an empty file, it stays closed and no message appears. If a readable project is missing settings, the app fills them in with defaults.
*   **Save As...**: Saves to another file. If you choose a different folder, the blueprint image is copied there too. If the image cannot be copied, the project is still saved and a message tells you.
*   **Speaker specs in a project**: When you open a project, the app automatically adds models from the file that are missing from your library. If a placed model already exists in the library with different specs, the speaker list and calculations use the project's specs. The saved library files are not overwritten, and a message lists the affected models.
*   **Report**: Click **[Report]** in the upper right. It switches to a clean print view listing all equipment details and the heatmap. You can print it to paper or save it as a PDF.
