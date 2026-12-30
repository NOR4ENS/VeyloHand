<p align="center"><img src="docs/icon.png" width="96" alt="VeyloHand"></p>
<h1 align="center">VeyloHand</h1>
<p align="center">Use your webcam to control virtual hands in SteamVR.</p>
<p align="center"><b>English</b> · <a href="README.ru.md">Русский</a> &nbsp; | &nbsp; Windows x64 · 1.3.0 · MIT</p>

VeyloHand turns a webcam feed into two virtual controllers via [Virtual Motion Tracker (VMT)](https://github.com/gpsnmeajp/VirtualMotionTracker/releases/tag/v0.15). Move individual fingers in **HANDS**, aim at menus in **WAND**, and walk or turn with gestures, a keyboard or a gamepad. Depth is estimated from a single camera. Good lighting and a clear view of both palms help.

![Color editor in English, shown with sample data](docs/site/colors-en.png)

## Choose one Windows download

[Visit the website](https://nor4ens.github.io/VeyloHand/?lang=en) or [download from GitHub Releases](https://github.com/NOR4ENS/VeyloHand/releases/latest).

| File | Use it for |
| --- | --- |
| `VeyloHand-1.3.0-Setup-x64.exe` | Regular use. Choose English or Russian and an installation directory. Adds Start menu and desktop shortcuts. |
| `VeyloHand-1.3.0-Portable-x64.exe` | Try the app without installation. It extracts to a temporary folder on each launch. Preferences still live in AppData. |
| `SHA256SUMS.txt` | Check each downloaded EXE against its corresponding line. |

**These builds are unsigned.** Windows may show an unknown publisher warning. A matching SHA-256 checks the file against the manifest. It does not authenticate the publisher. Run this in PowerShell in your download folder and compare the full hash for your file.

~~~powershell
Get-FileHash .\VeyloHand-1.3.0-*-x64.exe -Algorithm SHA256 | Format-List Path, Hash
Get-Content .\SHA256SUMS.txt
~~~

## First session

1. Install SteamVR in Steam and launch it once. Connect a webcam or a phone that Windows recognizes as a camera.
2. Open VeyloHand. Tracking tries to start automatically. Allow camera access and select the camera on the right. **Stop tracking** releases the camera.
3. If prompted, install VMT v0.15 through the app. Restart SteamVR and click **Check again**. Enabling an existing driver creates a backup next to `steamvr.vrsettings`. Global Safe Mode stays unchanged.
4. Pick **1× Standard** for an ordinary webcam or **0.5× Wide** for an ultrawide lens. Set the desk camera tilt. Start with medium stabilization.
5. Hold both hands still in a comfortable position, focus the window and press **Space**. Repeat after moving the camera or changing the lens or mirror setting.

## Appearance and uninstalling

Use the top menus for language and theme. Select **Colors** to edit the interface, window icon and hand markers with a live preview. The app header and window icon follow your theme immediately. System mode follows Windows light or dark mode. The EXE files, installer and shortcuts use the black and white icon.

![Dark, light, forest and gray theme icons](docs/themes.png)

Use a dedicated installation folder. To uninstall, go to **Settings → Apps → Installed apps → VeyloHand → Uninstall** or run `Uninstall VeyloHand.exe` in that folder. To remove Portable, close the app and delete its EXE. Both methods leave VMT and shared preferences in place.

Both editions share `%APPDATA%\vr-hand-tracking\settings.json` with version 1.1.0. A saved language takes priority over the installer choice, followed by the system language. Unsupported languages fall back to English.

## Controls

| Action | Gesture or key |
| --- | --- |
| Grip / Trigger | Make a fist / pinch thumb and index finger. In HANDS you can also bend your index finger. |
| SteamVR menu | Hold thumb and little finger together for about 0.6 seconds. |
| Movement | Pinch thumb and middle finger. Move your left hand to walk and your right hand sideways to turn. |
| Keyboard movement | WASD or arrows, Q/E to turn, Shift to sprint. These movement keys work in the background when keyboard mode and tracking are active. |
| Recenter / change mode / toggle movement | Space / G / L |
| Stabilization / lens | S / W, except when reserved for WASD |
| Rotate palms / mirror video | F / M |
| Reference space / headset camera | H / C |
| Desk tilt / switch camera | [ and ] / N or 0–5 |

### Troubleshooting

- **Low FPS** — disable preview. Preview rendering is limited to 30 FPS and is independent of detection. MediaPipe tries a worker and GPU first, with fallback paths for compatibility.
- **Hands appear reversed** — check mirror and swap hands, then recenter. Keep fingers visible. Occlusion and fast motion can cause tracking loss.
- **Waiting for VMT** — check the driver in SteamVR, restart SteamVR, then check OSC settings. Default destination is `127.0.0.1:39570`. Leave port `39571` free for replies.

Frames are processed on the device. MediaPipe may report usage and performance metrics to Google. The selected OSC endpoint receives tracking and input data. See [third-party notices and privacy information](THIRD_PARTY_NOTICES.md).

## Build on Windows x64

Tested with Node.js 26.15.0 and npm. The model and icons are included. Dependencies and build tools need network access on first use.

~~~powershell
npm ci
npm test
npm run smoke
npm run build
~~~

`npm run smoke` uses synthetic frames without opening the camera or sending VMT data. Run `npm start` to test live. To regenerate the icon and installer artwork from [the SVG](src/renderer/veylohand.svg), use `npm run icon` before building. Distributable files and SHA-256 hashes are in `dist/`.

**GitHub Actions** — choose **Actions → Build VeyloHand for Windows → Run workflow**. The manual workflow tests and builds the app on a Windows runner. Download both executables and the manifest from the run’s **Artifacts** section. Publishing a release is a separate step.

### Optional web installer

Setup works offline. The web installer is under 1 MiB and downloads about 106 MiB from a public GitHub release during installation.

In the manual workflow, select **Build the web installer for GitHub Releases**. Extract **VeyloHand-Web-x64** from **Artifacts**. Attach all three files from that run to a public release tagged `v1.3.0` in the same repository, preserving their names — `VeyloHand-1.3.0-WebSetup-x64.exe`, `veylohand-1.3.0-x64.nsis.7z` and `Web-SHA256SUMS.txt`. Users only need the WebSetup EXE. It verifies the package SHA-512 before extraction.

## License

Copyright © 2026 Xypic. You may modify and redistribute VeyloHand under the [MIT License](LICENSE). Keep the copyright and permission notice with copies and substantial portions. A link to the original repository is appreciated.
