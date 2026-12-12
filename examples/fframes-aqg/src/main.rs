use std::process::ExitCode;

use fframes::{
    AudioMap, Duration, EncoderOptions, FFramesContext, Frame, RenderOptions, Scene, Scenes, Svgr,
    Video, animation::Easing, cli, svgr, timeline,
};

const SANS: &str = "Arial, Liberation Sans, DejaVu Sans";
const MONO: &str = "Menlo, Liberation Mono, DejaVu Sans Mono";
const TEXT: &str = "#edf5ff";
const MUTED: &str = "#a4b8cd";
const GOLD: &str = "#ffd278";
const CYAN: &str = "#79d9ff";
const RED: &str = "#ff9b92";
const GREEN: &str = "#86eabd";

const INTRO_SECONDS: f32 = 5.0;
const CHECK_SECONDS: f32 = 5.0;
const SUPPRESS_SECONDS: f32 = 6.0;
const FIX_SECONDS: f32 = 5.0;
const TOTAL_SECONDS: f32 = INTRO_SECONDS + CHECK_SECONDS + SUPPRESS_SECONDS + FIX_SECONDS;

#[derive(Debug)]
struct AqgDemo;

impl Video for AqgDemo {
    const FPS: usize = 30;
    const WIDTH: usize = 1280;
    const HEIGHT: usize = 720;

    fn duration(&self) -> Duration<'_> {
        Duration::Auto
    }

    fn audio(&self) -> AudioMap<'_> {
        AudioMap::none()
    }

    fn define_scenes(&self) -> Scenes<'_> {
        Scenes::from(vec![&Intro as &dyn Scene, &CHECK, &SUPPRESS, &FIX])
    }

    fn render_frame<'a>(&'a self, frame: Frame, ctx: &FFramesContext<'a, '_>) -> Svgr<'a> {
        let progress = (1088.0 * frame.seconds() / TOTAL_SECONDS).max(0.5);
        svgr!(<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"
            width={ctx.current_video_size.width} height={ctx.current_video_size.height}>
            <defs>
                <linearGradient id="background" x2="1" y2="1">
                    <stop stop-color="#0c2239" />
                    <stop offset="1" stop-color="#070e1a" />
                </linearGradient>
            </defs>
            <rect width="1280" height="720" fill="url(#background)" />
            <g font-family={MONO} font-size="17" fill={MUTED}>
                <path d="M96 48 H124 L132 56 V76 H96 Z" fill="#233044" stroke={GOLD} />
                <path d="M106 62 L112 67 L122 56" fill="none" stroke={GOLD}
                    stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
                <text x="149" y="68" font-weight="bold" fill={TEXT}>"AGENT QUALITY GATE"</text>
                <text x="1184" y="68" text-anchor="end">"CODEX STOP HOOK"</text>
            </g>
            <path d="M96 98 H1184 M96 654 H1184" stroke="#2b425b" />
            {ctx.render_scenes(&frame)}
            <rect x="96" y="653" width={progress} height="2" fill={GOLD} />
        </svg>)
    }
}

#[derive(Debug)]
struct Intro;

impl Scene for Intro {
    fn name(&self) -> &'static str {
        "Policy"
    }

    fn duration(&self) -> Duration<'_> {
        Duration::Seconds(INTRO_SECONDS)
    }

    fn render_frame(&self, frame: Frame, _ctx: &FFramesContext<'_, '_>) -> Svgr<'_> {
        svgr!(<g font-family={SANS}>
            <text x="94" y="262" font-size="66" font-weight="bold" fill={TEXT}>"Check before"</text>
            <text x="94" y="336" font-size="66" font-weight="bold" fill={TEXT}>"the agent finishes."</text>
            <rect x="96" y="386" width="64" height="3" fill={GOLD} />
            <text x="96" y="443" font-size="27" fill={MUTED}>"AQG runs Oxlint and Fallow on"</text>
            <text x="96" y="479" font-size="27" fill={MUTED}>"JavaScript and TypeScript projects."</text>

            <rect x="736" y="173" width="448" height="385" rx="22" fill="#0c1726" stroke="#30465e" />
            <path d="M960 285 V382" stroke="#735d3f" stroke-width="2" stroke-dasharray="5 5" />
            <path d="M780 429 H1140" fill="none" stroke="#294b67" stroke-width="3" />
            <rect x="781" y="216" width="358" height="70" rx="10" fill="#1f2530" stroke="#735d3f" />
            <text x="960" y="258" text-anchor="middle" font-size="24" fill={GOLD}>"Policy outside the repository"</text>

            <path d="M924 474 V415 L947 386 H973 L996 415 V474 Z"
                fill="#17283a" stroke={GOLD} stroke-width="3" />
            <path d="M938 460 V421 L953 401 H967 L982 421 V460 Z"
                fill="#102033" stroke="#735d3f" />
            <text x="960" y="442" text-anchor="middle" font-family={MONO}
                font-weight="bold" font-size="21" fill={GOLD}>"AQG"</text>
            <circle cx="780" cy="429" r="5" fill={CYAN} />
            <circle cx="1140" cy="429" r="5" fill={GREEN} />
            <circle cy="429" r="5" fill={CYAN}
                cx={frame.animate(timeline!(at 0.45 => 1.8, animate 780.0_f32 => 920.0, Easing::EaseInOut))}
                opacity={frame.animate(timeline!(at 1.7 => 1.9, animate 1.0_f32 => 0.0, Easing::EaseOut))} />
            <circle cy="429" r="5" fill={GREEN}
                cx={frame.animate(timeline!(at 1.9 => 3.2, animate 1000.0_f32 => 1140.0, Easing::EaseInOut))}
                opacity={frame.animate(timeline!(at 1.9 => 2.1, animate 0.0_f32 => 1.0, Easing::EaseOut))} />
            <text x="780" y="510" font-size="22" fill={MUTED}>"Agent edit"</text>
            <text x="1140" y="510" font-size="22" text-anchor="end" fill={MUTED}>"Finish"</text>
        </g>)
    }
}

#[derive(Debug)]
struct CodeLine {
    text: &'static str,
    color: &'static str,
    background: &'static str,
}

const DEBUGGER: CodeLine = CodeLine {
    text: "debugger;",
    color: RED,
    background: "#34222d",
};
const DIRECTIVE: CodeLine = CodeLine {
    text: "// eslint-disable-next-line no-debugger",
    color: GOLD,
    background: "#332b24",
};
const EXPORT: CodeLine = CodeLine {
    text: "export const value = 1;",
    color: CYAN,
    background: "none",
};

#[derive(Debug)]
struct Verification {
    name: &'static str,
    seconds: f32,
    title: &'static str,
    code: &'static [CodeLine],
    diagnostic_location: Option<&'static str>,
    caption: &'static str,
}

const CHECK: Verification = Verification {
    name: "Block",
    seconds: CHECK_SECONDS,
    title: "AQG blocks the stop",
    code: &[DEBUGGER, EXPORT],
    diagnostic_location: Some("src/index.ts:1:1: error no-debugger:"),
    caption: "The stop hook returns the diagnostic to the agent.",
};
const SUPPRESS: Verification = Verification {
    name: "Suppress",
    seconds: SUPPRESS_SECONDS,
    title: "The rule stays active",
    code: &[DIRECTIVE, DEBUGGER, EXPORT],
    diagnostic_location: Some("src/index.ts:2:1: error no-debugger:"),
    caption: "A local disable directive cannot turn off this rule.",
};
const FIX: Verification = Verification {
    name: "Fix",
    seconds: FIX_SECONDS,
    title: "The fix passes verification",
    code: &[EXPORT],
    diagnostic_location: None,
    caption: "The agent removes the debugger statement and can finish.",
};

impl Scene for Verification {
    fn name(&self) -> &'static str {
        self.name
    }

    fn duration(&self) -> Duration<'_> {
        Duration::Seconds(self.seconds)
    }

    fn render_frame(&self, frame: Frame, _ctx: &FFramesContext<'_, '_>) -> Svgr<'_> {
        let lines: Vec<Svgr<'_>> = self
            .code
            .iter()
            .enumerate()
            .map(|(index, line)| {
                let y = 357 + index * 45;
                svgr!(<g>
                <rect x="108" y={y - 28} width="520" height="43" rx="6" fill={line.background} />
                <text x="125" y={y} fill={MUTED}>{(index + 1).to_string()}</text>
                <text x="164" y={y} fill={line.color}>{line.text}</text>
            </g>)
            })
            .collect();
        let (output, verdict, accent, verdict_background) = match self.diagnostic_location {
            Some(location) => (
                svgr!(<g fill={RED}>
                <text x="708" y="357">{location}</text>
                <text x="708" y="387">"`debugger` statement is not allowed"</text>
            </g>),
                "STOP BLOCKED",
                RED,
                "#382530",
            ),
            None => (
                svgr!(<text x="708" y="357" fill={GREEN}>"verify: ok"</text>),
                "STOP ALLOWED",
                GREEN,
                "#16342f",
            ),
        };

        svgr!(<g>
            <text x="94" y="196" font-family={SANS} font-size="66" font-weight="bold" fill={TEXT}>
                {self.title}
            </text>
            <rect x="96" y="252" width="544" height="276" rx="16" fill="#0d1828" stroke="#30465e" />
            <rect x="684" y="252" width="500" height="276" rx="16" fill="#0a1524" stroke="#30465e" />
            <path d="M96 310 H640 M684 310 H1184" stroke="#30465e" />
            <path d="M648 386 H674 M668 380 L674 386 L668 392" fill="none"
                stroke={accent} stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
                opacity={frame.animate(timeline!(at 0.02 => 0.3, animate 0.25_f32 => 1.0, Easing::EaseOut))} />
            <g font-family={MONO} font-size="19">
                <text x="121" y="289" fill={TEXT}>"src/index.ts"</text>
                <text x="708" y="289" fill={TEXT}>"verify"</text>
                {lines}
                <g opacity={frame.animate(timeline!(at 0.18 => 0.56, animate 0.0_f32 => 1.0, Easing::EaseOut))}>
                    {output}
                </g>
                <g opacity={frame.animate(timeline!(at 0.52 => 0.90, animate 0.0_f32 => 1.0, Easing::EaseOut))}>
                    <rect x="708" y="444" width="177" height="43" rx="7"
                        fill={verdict_background} stroke={accent} />
                    <circle cx="726" cy="465" r="4" fill={accent} />
                    <text x="741" y="472" font-size="17" font-weight="bold" fill={accent}>{verdict}</text>
                </g>
            </g>
            <text x="96" y="599" font-family={SANS} font-size="28" fill={MUTED}>{self.caption}</text>
        </g>)
    }
}

fn main() -> ExitCode {
    cli::new(
        &AqgDemo,
        RenderOptions {
            load_system_fonts: true,
            video_encoder_options: EncoderOptions {
                preferred_encoder: Some("libx264"),
                codec_params: Some(&[("crf", "18"), ("preset", "fast"), ("tune", "animation")]),
                ..Default::default()
            },
            ..Default::default()
        },
    )
    .default_output("aqg-demo.mp4")
    .run()
}
