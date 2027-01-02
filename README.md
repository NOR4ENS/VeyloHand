<p align="center">
  <a href="https://nor4ens.github.io/VeyloHand/?lang=en"><img src="docs/site/banner-en.png" width="100%" alt="VeyloHand — SteamVR hand tracking with one webcam"></a>
</p>

<p align="center">
  <strong>English</strong> · <a href="README.ru.md" lang="ru">Русский</a> &nbsp; · &nbsp;
  <a href="https://nor4ens.github.io/VeyloHand/?lang=en">Website</a> ·
  <a href="https://github.com/NOR4ENS/VeyloHand/releases/latest">Latest release</a> ·
  <a href="LICENSE">MIT</a>
</p>

VeyloHand uses one webcam to turn your hands into two SteamVR controllers. Make a fist to grab a cube, turn your wrist to rotate it, then open your hand to let go. **HANDS** tracks individual fingers. **WAND** gives you a ray for pointing at menus.

## Download for Windows x64

| [Version 1.6.6](docs/releases/v1.6.6.md) | Choose one build |
| --- | --- |
| **[Download Setup](https://github.com/NOR4ENS/VeyloHand/releases/download/v1.6.6/VeyloHand-1.6.6-Setup-x64.exe)** | Install in a folder of your choice. Includes an English or Russian installer, desktop and Start menu shortcuts, and an uninstaller. |
| **[Download Portable](https://github.com/NOR4ENS/VeyloHand/releases/download/v1.6.6/VeyloHand-1.6.6-Portable-x64.exe)** | Run without installing. The app extracts to a temporary folder on each launch and saves preferences in AppData. |

**Both EXEs are unsigned.** Windows may show an unknown publisher warning. [Download the SHA-256 checksums](https://github.com/NOR4ENS/VeyloHand/releases/download/v1.6.6/SHA256SUMS.txt) to check your file.

<details>
<summary>Verify the download in PowerShell</summary>

Save `SHA256SUMS.txt` beside the EXE. Open PowerShell in that folder and run these commands.

~~~powershell
Get-FileHash .\VeyloHand-1.6.6-*-x64.exe -Algorithm SHA256 | Format-List Path, Hash
Get-Content .\SHA256SUMS.txt
~~~

Compare the entire hash with the line for your EXE. A match confirms that your file agrees with the manifest. The publisher’s identity remains unverified.

</details>

## Quick start

1. **Connect your camera.** Install SteamVR in Steam and launch it once. Use a webcam or a [phone that Windows recognizes as a camera](https://nor4ens.github.io/VeyloHand/?lang=en#phone). Open VeyloHand, allow camera access and select the camera under **Tracking**.
2. **Connect to SteamVR.** If prompted, install or enable [Virtual Motion Tracker (VMT) v0.15](https://github.com/gpsnmeajp/VirtualMotionTracker/releases/tag/v0.15) in VeyloHand. Restart SteamVR and click **Check again**.
3. **Set the camera position.** For a camera facing you from the monitor, click **Desk defaults** to reset calibration and orientation. For a forward-facing camera on your headset, enable **Headset camera**. Choose **1× Standard** or **0.5× Wide** to match your lens.
4. **Calibrate both hands.** Click **Calibrate both hands**, spread your hands slightly and hold still for about a second. Press <kbd>V</kbd> to check both hands in **VR view**. Close one fist and watch the fingers curl.

**No camera handy?** Try [knocking over a tower](#physics) with the built-in simulation or [check a local video](#video-review).

## Inside the app

<table>
  <tr>
    <td width="50%" align="center">
      <a href="docs/app-en.png"><img src="docs/app-en.png" alt="Camera preview with tracked hands and the camera settings panel"></a><br>
      <a href="#quick-start"><b>Camera setup</b></a>
    </td>
    <td width="50%" align="center">
      <a href="docs/site/pose-en.png"><img src="docs/site/pose-en.png" alt="Two 3D hands with different cuff colors in VR view"></a><br>
      <a href="#tracking"><b>3D hands</b></a>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/site/physics-en.png"><img src="docs/site/physics-en.png" alt="Cubes in motion in the Knockdown test scene"></a><br>
      <a href="#physics"><b>Physics tests</b></a>
    </td>
    <td width="50%" align="center">
      <a href="docs/site/colors-en.png"><img src="docs/site/colors-en.png" alt="Color editor for the interface, window icon and tracking markers"></a><br>
      <a href="#appearance"><b>Custom colors</b></a>
    </td>
  </tr>
</table>

<p align="center"><em>VeyloHand 1.6.6 with sample data. Select an image to enlarge it.</em></p>

[Controls](#controls) · [Tracking](#tracking) · [Video review](#video-review) · [Troubleshooting](#troubleshooting) · [Preferences](#preferences-and-removal) · [Build](#build-on-windows-x64)

## Controls

Press <kbd>G</kbd> to switch between **HANDS** and **WAND**. In the **Controls** tab, you can switch between gestures, keyboard movement and **Off**. Gamepads work when movement is enabled.

| Action | Gesture |
| --- | --- |
| Grab and release | Make a fist to grab. Open your hand to release. |
| Trigger | Pinch your thumb and index finger. In HANDS you can also curl your index finger. |
| Walk and turn | Pinch your thumb and middle finger. Move your left hand to walk or move your right hand sideways to turn. |
| SteamVR menu | Face your palm toward the camera. Hold your thumb and little finger together for about 0.6 seconds. In HANDS, keep your index and middle fingers straight. |
| A and B in WAND | Touch your thumb to your ring finger for A. Touch it to your middle finger for B when gesture movement is off. |

**Aiming.** In WAND, aim the ray before you pinch. VeyloHand briefly steadies the controller as you press and release the trigger. Move your whole hand or turn your wrist to change targets.

**Keyboard movement.** Use <kbd>WASD</kbd> or the arrow keys to walk, <kbd>Q</kbd> and <kbd>E</kbd> to turn, and hold <kbd>Shift</kbd> to sprint. With keyboard mode and tracking active, these keys work even when the game has focus.

<details>
<summary>Keyboard shortcuts in the main window</summary>

| Key | Action |
| --- | --- |
| <kbd>Space</kbd> | Center using the visible hands, even if only one is in view |
| <kbd>Esc</kbd> | Cancel calibration or release all grips held outside the frame |
| <kbd>V</kbd> | Switch between Camera and VR view |
| <kbd>G</kbd> | Switch between HANDS and WAND |
| <kbd>L</kbd> | Toggle movement and turning |
| <kbd>S</kbd> / <kbd>W</kbd> | Cycle stabilization / change lens when WASD is off |
| <kbd>F</kbd> / <kbd>M</kbd> | Rotate palms 180° / mirror the camera preview |
| <kbd>H</kbd> / <kbd>C</kbd> | Cycle reference space / toggle headset camera |
| <kbd>[</kbd> / <kbd>]</kbd> | Adjust palm tilt for a desk camera in 5° steps |
| <kbd>N</kbd> / <kbd>0</kbd>–<kbd>5</kbd> | Switch to the next camera / select by number |

</details>

### Holding objects outside the frame

Once you have a grip, move your fist out of view. **Grip held** means the controller keeps its last position, orientation and finger curls. Bring your fist back to move the object again. Return with an open hand to release it at the last tracked position. Press <kbd>Esc</kbd> in the main window to release all offscreen grips. During calibration, the first press cancels calibration.

The trigger, buttons and movement gestures reset as soon as the hand leaves the frame. The grip stays active while the camera keeps delivering frames. Stopping tracking or losing results for 1.5 seconds disconnects both controllers.

## Tracking

Select **HANDS** and press <kbd>V</kbd>. Choose **3D hands** or **Skeleton** below the preview. VeyloHand remembers the display style. Drag the background to change the viewing angle. This only changes the preview. Each game can use its own hand models and offsets.

| What to test | What to look for |
| --- | --- |
| Depth | In **Left side** or **Right side**, tilt your fingers forward and back with your palm still. The palm should stay near the same grid line. Reach forward with your whole arm and watch it cross the grid. |
| Left and right | Choose **Back**, cross your hands and separate them. Each cuff should still match the dot beside the corresponding hand name. If the colors are reversed, release any grips and show both open palms apart for half a second. |
| Return to view | Move one hand out of frame and bring it back in a different spot. The controller eases into large changes in position or orientation and filters small ones normally. Try this while holding a cube. It should stay in your grip without knocking other cubes away during the transition. |

<details>
<summary>Calibration, desk defaults and detection limits</summary>

Tracking tries to start when you open the app. **Stop tracking** releases the camera. For best results, use even lighting and keep wrists and fingertips in view. An edge-on palm looks narrower in the image. A single camera can mistake this for movement away from the lens. If your hand drifts when you turn it, [check the camera angle and calibration](https://nor4ens.github.io/VeyloHand/?lang=en#depth). Smoothing reduces jitter and adds delay. It cannot recover motion hidden from the camera.

**Desk defaults** selects HANDS, Auto and mirrored preview. It keeps the camera and lens but resets calibration, direction, tilt, palm rotation, input mirroring, depth inversion and hand swapping. It also restores the default wrist directions.

**Calibrate both hands** sets the center and estimates each palm’s size separately to stabilize depth as your fingers bend. The progress bar restarts if a hand moves too far or disappears. Press <kbd>Esc</kbd> to cancel. After 15 seconds without a stable pose, the previous center stays in place. Recalibrate after moving the camera or changing the mount or lens. Use **Center hands** or <kbd>Space</kbd> for a quick center.

Try showing the back of an open hand, curling the index finger and then making a fist. The tracker checks wrist orientation using the wrist and four knuckles. An edge-on hand or hidden joints make it harder to tell which way the palm faces. The tracker accounts for perspective as the wrist and knuckles move to different depths. It checks for duplicate detections and uses recent motion and knuckle positions to verify hand labels. Automatic correction requires consistent readings and waits for you to let go of held objects.

</details>

<details>
<summary>Camera position, mirrored input and reversed depth</summary>

- **Desk camera.** Reach toward the lens to move forward in SteamVR. In the default **Mirror** view, your left hand stays on the left and comes toward you on screen.
- **Headset camera.** Reach away from the lens to move forward. The default **Back** view looks in the player’s direction. **Front** reverses the sides on screen.
- **Reversed movement.** In **Back**, move your hand to the right. If it moves left, check the mount. If the camera or its software already mirrors the image, enable **Tracking → Tracking and lens → Camera feed is mirrored** and recalibrate. <kbd>M</kbd> only mirrors the camera preview.
- **Wrong hand color.** If your right hand moves correctly but consistently matches the **Left hand** indicator, toggle **Controls → Swap hands**.
- **Reversed depth in the game and preview.** Enable **Tracking → Camera → Invert depth**. It preserves the calibrated center. Changing the mount resets this switch.

</details>

<details>
<summary>Wrist tilt, turn and palm rotation</summary>

In **Left side** or **Right side**, point your fingers up and then tilt your hand until it lies flat. Switch to **Top** and turn your hand sideways, thumb toward you. The thumb should point toward the bottom of the screen.

Since 1.6.2, forward and backward tilt and rotation about the vertical axis are reversed by default for both hands in HANDS and WAND. To restore the 1.6.1 directions, turn off **Tracking → Camera → Reverse wrist tilt and turn**. This affects the preview and SteamVR, keeping reach, calibration and rotation in the plane of the screen unchanged. Your choice survives restarts and mount changes. **Desk defaults** turns the switch back on.

If an upright hand lies sideways in a game, use HANDS and open **Tracking → Tracking and lens**. Start with both palm rolls at **0°**. Try **−90°** or **+90°** for the affected hand, then fine-tune with the slider. **0°** clears the adjustment. Desk tilt affects only wrist orientation.

</details>

### Align the headset

If reaching forward looks correct in the preview but moves your hands sideways or backward in a game, check **Reference space**. **Auto** follows the headset’s position for a desk camera and its position and rotation for a headset camera. **Room** uses a fixed origin. Auto falls back to Room when the headset is disconnected.

For a desk camera, connect VMT and your headset, then select **Auto**. Face the monitor and keep the headset level and still. Click **Align to headset** and wait for the angle to appear. This sets the horizontal direction for both SteamVR controllers while keeping the selected preview angle.

Click **Reset direction** to remove the correction. Repeat after disconnecting, restarting or changing the camera or mount. If the headset moves too much during measurement, the previous direction stays in effect.

## Physics

Press <kbd>V</kbd> and select **Test scene → Knockdown**. A fourth cube flies into a tower of three. Click **Pause → Restart** to return to the first frame, then **Step** to advance 1/30 second at a time. Drag the background to change the angle. Click **Resume** to continue or **¼×** for slow motion.

The cubes appear only in the preview. Choosing a scene replaces the current cubes. **Pausing releases cubes in the preview while SteamVR tracking and grips stay active.** After resuming, open your hand and make a fist again to pick up a cube.

<details>
<summary>Other scenes and cube controls with a mouse or hands</summary>

- **Collision** sends two cubes toward each other. **Throw** shows a bouncing arc. **Spin** shows a cube turning as it falls. **Stack** sets up a tower for you to knock down.
- **Free play** starts with one cube. Click **+ Cube** to add cubes to any scene, up to 12 in total. **Clear** removes all cubes.
- **Mouse.** Even with the camera off, left-drag to move, right-drag horizontally or vertically to rotate and hold <kbd>Shift</kbd> while right-dragging horizontally to roll around the viewing axis. Scroll down to bring a cube closer or up to push it away. Release in motion to throw.
- **Hands.** Enable tracking and grip gestures. Move an open hand near a cube until its edges light up. Make a fist, lift it and turn your wrist to rotate the cube on all three axes. Open your hand in motion to throw. Hold a cube in each hand or swipe with an open palm to knock a cube aside.

</details>

## Video review

Under **Tracking → Camera**, click **Check a video** and open a local MP4 (H.264) or WebM. Live tracking stops. The video stays on your PC. Poses and button presses from the recording stay out of SteamVR.

1. Compare the recording and **VR view** side by side. Choose any of the six angles. Slow playback to **0.5×** or **0.25×**, or click **Pause** and use **−0.1 / +0.1** to step in tenths of a second.
2. Try another mount, lens or controller mode. Use **Mirrored input** for a mirrored recording. After changing the mount, lens or input mirroring, pause with both hands visible in a comfortable pose and click **Center this video**.
3. Try **Swap hands**, **Invert depth** or **Reverse wrist tilt and turn**. In HANDS you can also adjust each wrist angle and switch between 3D hands and a skeleton. Cubes are available only in the main window.
4. **Restore** returns to the settings and center from when you opened the clip. Changes apply only to that recording. Close it with <kbd>Esc</kbd> or **×** and click **Start tracking** to return to the camera.

## Appearance

Choose a language and theme at the top of the window. **System** follows Windows light or dark mode. Open **Colors** to change the interface, window icon and tracking markers. Choose distinct colors for the left and right hands so you can follow them as they cross. Preview the changes and click **Save palette**. The installer, EXEs and shortcuts keep the black and white icon.

![Dark, Light, Forest and Gray themes with their window icons and color swatches](docs/themes.png)

## Troubleshooting

| Symptom | Try this |
| --- | --- |
| Camera missing | Reconnect it and restart tracking. The list refreshes when devices change. Select another camera manually to switch sources. |
| Hands lag behind small movements | Open **Tracking → Tracking and lens → Stabilization**. Compare **Medium** with **Low**. Low responds faster but can show more jitter. |
| Low FPS | Turn off the preview. Its 30 FPS limit is independent of detection speed. MediaPipe tries a worker and GPU first and can fall back to other processing modes. |
| Hands swapped or snapping upright | Check **Back** view, lens and mount. Keep the entire hand in frame. Check [mirroring and hand colors](#tracking), then recalibrate. |
| Forward motion looks wrong only in a game | [Align the headset](#align-the-headset) while facing the monitor. |
| Waiting for VMT | Enable the VMT driver in SteamVR and restart SteamVR. Check OSC settings. The default destination is `127.0.0.1:39570`. Leave port `39571` free for replies. |

When enabling an existing VMT driver, VeyloHand creates a backup next to `steamvr.vrsettings`. The global SteamVR Safe Mode setting stays unchanged.

**Privacy.** MediaPipe processes frames locally and may report usage and performance metrics to Google. The configured OSC destination receives tracking and input data. [Third-party notices and privacy information](THIRD_PARTY_NOTICES.md)

## Preferences and removal

Setup and Portable share `%APPDATA%\vr-hand-tracking\settings.json` with version 1.1.0. The app checks your saved language first, then the installer and system languages. It falls back to English.

- **Setup.** Use a dedicated folder when installing. To uninstall, open **Settings → Apps → Installed apps → VeyloHand → Uninstall** or run `Uninstall VeyloHand.exe` in that folder.
- **Portable.** Close the app and delete the EXE.

Both methods leave VMT and shared preferences in place.

## Build on Windows x64

The project includes the model and icons. Testing used Node.js 26.15.0 and npm. The first build needs internet access to download dependencies and tools.

~~~powershell
npm ci
npm test
npm run smoke
npm run build
~~~

`npm run smoke` processes synthetic frames without opening the camera or sending data to VMT. Use `npm start` for live tracking. To regenerate the icons and installer artwork from the [SVG](src/renderer/veylohand.svg), run `npm run icon` before building. Both EXEs and their SHA-256 checksums appear in `dist/`.

<details>
<summary>GitHub Actions and publishing a release</summary>

For a test build, choose **Actions → Build VeyloHand for Windows → Run workflow**. Download both EXEs and the manifest from **Artifacts**. Manual runs leave releases unchanged.

Pushing a stable tag such as `v1.6.6` starts a public release. The version must match `package.json` and have a corresponding [release notes file](docs/releases/v1.6.6.md). The [workflow](.github/workflows/windows.yml) tests the app, builds both EXEs, launches Portable and checks the hashes before publishing the EXEs and `SHA256SUMS.txt`.

</details>

<details>
<summary>Optional web installer</summary>

Setup works offline. The web installer is under 1 MiB and downloads about 106 MiB from a public GitHub release during installation.

In the manual workflow, select **Build the web installer for GitHub Releases**. Extract **VeyloHand-Web-x64** from **Artifacts**. Attach these three files from the same run to the public `v1.6.6` release in the same repository, preserving their names.

- `VeyloHand-1.6.6-WebSetup-x64.exe`
- `veylohand-1.6.6-x64.nsis.7z`
- `Web-SHA256SUMS.txt`

Users only need the WebSetup EXE. It verifies the package SHA-512 before extraction.

</details>

## License

Copyright © 2026 Sean. The [MIT License](LICENSE) permits modification and redistribution. Keep the copyright and permission notice with copies and substantial portions. A link to the original repository is appreciated.

[↑ Downloads](#download-for-windows-x64) · [Quick start](#quick-start) · [Русский](README.ru.md)
