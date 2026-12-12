# AQG video demo

This 21-second clip shows one Codex stop-hook cycle. AQG reports `no-debugger`. A local `eslint-disable-next-line` directive leaves the diagnostic active. After the agent removes the `debugger` statement, AQG reports `verify: ok` and the stop hook allows the turn to finish.

The silent clip uses a shortened AQG transcript from the [locked-rule fixture](../../system/tests/gate/.quality-fixtures/execute-verify/locked-rules-directive/src/index.ts).

## Render

Use a current stable Rust toolchain on macOS or Linux. The build needs a C toolchain, `pkg-config`, and x264 development files. Cargo can download a prebuilt FFmpeg. For a source build, see the [fframes build guide](https://github.com/dmtrkovalenko/fframes#requirements).

The demo uses system fonts. On Linux, install Liberation Sans and Liberation Mono if your system has no compatible fonts.

From the AQG repository root, run:

```sh
mkdir -p artifacts
cargo run --manifest-path examples/fframes-aqg/Cargo.toml --release --locked -- \
  render --output artifacts/aqg-demo.mp4
```

To inspect the same video by scene and export a contact sheet:

```sh
cargo run --manifest-path examples/fframes-aqg/Cargo.toml --release --locked -- timeline
cargo run --manifest-path examples/fframes-aqg/Cargo.toml --release --locked -- \
  strip '2s,7s,12s,18s' --columns 2 --width 1280 --output artifacts/aqg-demo-strip.png
```

## How it works

`AqgDemo` sets the frame size and frame rate. fframes places the four `Scene` values on a timeline and supplies the time of each frame. `svgr!` builds the SVG for that frame. `timeline!` animates the signal in the policy diagram and the appearance of each verification result. The built-in CPU renderer draws the frames. FFmpeg encodes them as H.264 in an MP4 file.

Edit the scene content and timing in [src/main.rs](src/main.rs). The example uses its own Cargo crate and lockfile.
