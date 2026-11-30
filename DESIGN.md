# Assembly CRM design standards

## Foundations

Use the Assembly mark, Archivo and one purple accent. The intended workspace uses a light neutral sidebar, white canvas, fine dividers and dark text. The current dark theme predates this direction. Migrate shared styles together and test contrast in rendered states. Keep palette, spacing, radii, type and interaction tokens in brand.css. Use the spacing scale 4, 8, 12, 16, 24, 32, 48 and 64px. Use tabular numbers and consistent GBP precision in financial comparisons.

## Screen hierarchy

Today prioritises overdue work and the next sales action. Sales targets owns revenue progress, pace, forecast and mix, in that order. Pipeline exposes stage, recurring value, one-off fees and the next action. Prospecting starts with a venue or discovery search. Reveal subscriber scenarios and pricing when a prospect is selected. Use actual CRM records in production and isolate development fixtures.

## Components and behaviour

Reuse current navigation, form controls, native dialogs and tables. Give each screen one primary action. Group metrics with typography and whitespace. Reserve containers for items that move, open or need independent scrolling. Use compact secondary controls, descriptive empty states, named dialogs, keyboard-accessible actions and visible focus. Use brief functional transitions around 180ms and respect reduced motion. Name units, periods and assumptions beside forecasts. Show forecast and received revenue distinctly.

## Verification

Review desktop, tablet and phone layouts with empty and populated records. Exercise keyboard search, navigation, form validation, save failures, filters and dialog dismissal. Check accessible names, contrast, touch targets, focus restoration and reduced motion against the WCAG 2.2 AA target. Inspect screenshots before and after significant changes. Preserve data, formulas, integrations and all existing actions during visual updates.
