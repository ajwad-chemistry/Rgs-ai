# Light Red UI Redesign Report

## 1. Exact Light Red Palette Tokens (Zero Pink)
Applied consistently across both native Jetpack Compose (`AuraTheme.kt`, `AuraComposeScreens.kt`) and WebView Settings/Gates (`nayra-ai/index.html`):

| Token Role | Hex Color | Usage |
|---|---|---|
| **Background** | `#FCEBEC` | Onboarding screen, Settings drawer, Gate card base, Input surface |
| **Card Surface** | `#F5C8CB` | `AuraLightCard`, `.maya-card`, `.inbox-item.unread`, `.aura-gate-reason` |
| **Accent / Border** | `#EFA0A6` | Card outlines, dividers, inactive chip borders, input borders |
| **Primary Action** | `#C93645` | Primary buttons, active tab pills, switches, card section headers |
| **Primary Text** | `#292929` | Body copy, form labels, field text, headings |

## 2. Preserved Home Identity
- The main AURA AI Reactor Orb home stage (`#000000` / `#ff2d1a` crimson telemetry orb + Zoya voice bar) remains preserved as designed, while all Settings, Onboarding, Permission Center, Privacy Gate, Auth Gate, and Moderation Gate surfaces use the Light Red Material 3 / CSS design system without any legacy pink/rose (`#fff1f2`, `#fb7185`, `#e11d48`) remnants.
