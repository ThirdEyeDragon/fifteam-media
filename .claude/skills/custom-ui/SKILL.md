---
name: custom-ui
description: Keep the app's existing colorway, gradients, and layout intact while eliminating AI-style card clutter, unnecessary labels, filler text, and emojis whenever building or editing UI.
---

# Custom UI Design Rules

Preserve the app's existing colorway, gradients, and overall structure. Do NOT redesign the theme or strip out intentional gradients. Instead, clean up how elements are grouped, labeled, and spaced so the UI looks intentionally engineered rather than AI-generated.

## 1. Preserve Existing Theme & Gradients
- **Keep existing colors and gradients:** Reuse the exact colors, gradients, and theme variables already established in the codebase. Never replace them with a different palette.
- **Match existing styling:** Any new screen, modal, or component must pull from the existing theme tokens and match the visual feel of what is already built.

## 2. Eliminate Padded Card Clutter
- **Stop boxing every single stat or label:** Never wrap individual metrics, status indicators, toggles, or small labels inside their own standalone padded, rounded cards.
- **Group with layout, not boxes:** Use clean alignment, spacing, subtle 1px dividers, or shared surfaces to organize related controls and readouts inside one cohesive container rather than nested card-inside-card stacks.
- **Keep corner radii consistent:** Match the existing app's corner radius and padding scale instead of adding oversized rounded pill cards everywhere.

## 3. Zero Unneeded Labels, Filler Text, or Emojis
- **NEVER use emojis** anywhere in UI labels, headers, buttons, badges, empty states, or status messages.
- **Cut redundant labels and helper text:** If a control, value, or state is already clear from context (for example, a slider value with units like `28 Hz` or an obvious toggle), do not add extra descriptive subtitles, tooltips, or explanatory sentences underneath it.
- **Keep copy terse and functional:** Use short, direct labels (1–3 words max). Never write conversational AI filler, onboarding fluff, or multi-sentence descriptions inside the interface.

## 4. Build Workflow
1. Read the existing stylesheet/theme and surrounding components before writing new UI code.
2. Only modify what was requested—do not refactor or restyle untouched screens.
3. Build one component or section at a time and keep number readouts aligned (`tabular-nums`) so live values stay steady.