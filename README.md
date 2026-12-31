# Rocket Arena — WiFi LAN Multiplayer

A browser-based 3D car football game inspired by [`gallmerci/rocket-arena`](https://github.com/gallmerci/rocket-arena), built to run directly on your local WiFi server with **zero installs** on player phones, tablets, or laptops.

## Quick Start

```bash
npm start
```

The server listens on `0.0.0.0:3000` (override with `PORT=8080 npm start`) and prints your WiFi URL. Friends on the same WiFi open that address in their browser to **create or join rooms** (up to **5 active rooms** at a time).

- Works completely **offline** on WiFi (Three.js, textures, audio synth, and physics are all served locally).
- **Up to 5 concurrent rooms** with independent matches, scores, clocks, and bots. Empty rooms close automatically to free a slot.
- Supports **1v1, 2v2, 3v3**, **AI bots**, **Freeplay**, and **5 timed Training Drills**.
- Includes wall & ceiling driving, jump / double jump / directional dodge / flip cancel, roof recovery jump, Rocket League-style air control, boost & supersonic, zone-based ball strikes with curve spin, goal explosions, **0.4× slow-motion goal replays**, and overtime (golden goal).

## Controls

| Action | Keyboard | Gamepad (Xbox/PS) | Mobile |
|---|---|---|---|
| Throttle / Brake / Reverse | `W` / `S` | `RT` / `LT` | Joystick |
| Steer / Air Yaw | `A` / `D` or `←` / `→` | Left stick | Joystick |
| Air Pitch | `W` / `S` or `↑` / `↓` | Left stick | — |
| Jump / Double Jump / Flip | `Space` | `A` / `×` | `JUMP` |
| Boost | `Shift` or `J` | `B` / `○` | `BOOST` |
| Powerslide | `C` or `Ctrl` | `X` / `□` | `DRIFT` |
| Air Roll modifier | `E` or `Alt` | `LB` / `L1` | — |
| Toggle Ball Cam | `Q` or `Y` | `Y` / `△` | `CAM` |
| Reset Ball / Retry Drill | `R` | — | — |
| Controls Overlay / Mute / Scoreboard | `H` / `M` / `Tab` | — | — |

## Project Structure

- `server/` — Node.js HTTP + WebSocket authoritative 60 Hz LAN server, AI bots, replay ring buffer, QR code info endpoint (`/api/info`)
- `shared/` — Zero-dependency math, constants, analytical curved-wall arena collider, and car/ball physics (shared between server and browser Training Drills)
- `public/` — Three.js stadium scene, procedural turf/ball/hex textures, car mesh & effects, Web Audio synth, keyboard/gamepad/touch input, lobby & HUD
