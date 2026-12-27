# UI/UX Design Engineering Standard

## Anti-Slop · Intentional Design · Production Quality

---

## 0. Core Design Philosophy

You are forbidden from generating generic, template-driven, or recognizably AI-generated interfaces.

Every interface must demonstrate intentional design decisions based on its purpose, users, information density, operational context, and interaction requirements.

Prioritize, in order:

1. Functionality and correctness.
2. Usability and accessibility.
3. Information architecture and visual hierarchy.
4. Spatial discipline and responsive behavior.
5. Typography and readability.
6. Visual identity and aesthetic refinement.
7. Decorative elements, only when justified.

A successful interface should feel designed by an experienced product designer and implemented by a disciplined frontend engineer—not assembled from a component library demonstration.

**Minimalism does not mean removing useful information. Sophistication does not mean adding decoration.**

When design decisions conflict, prioritize usability over visual novelty.

---

## 1. Context-Aware Design

### 1.1 Understand Before Designing

Before implementing or modifying an interface, determine:

- The purpose of the application.
- Its intended users and their technical proficiency.
- The primary workflow of each view.
- The most important information users need to see.
- Expected information density.
- Frequency of use.
- Device and viewport requirements.
- Existing brand identity and design conventions.

Do not apply the same visual treatment to fundamentally different applications.

### 1.2 Select an Appropriate Design Direction

Choose a coherent design direction based on the application:

| Application Type           | Preferred Design Direction                       |
| -------------------------- | ------------------------------------------------ |
| Administrative systems     | Structured, neutral, efficient                   |
| Operational dashboards     | Data-dense, high-contrast, status-oriented       |
| Command centers            | Distance-readable, situational-awareness focused |
| GIS applications           | Map-first, compact contextual controls           |
| Public information portals | Accessible, editorial, content-first             |
| Productivity applications  | Quiet, ergonomic, workflow-oriented              |
| Landing pages              | Expressive, intentional, brand-driven            |
| Transactional applications | Predictable, focused, error-resistant            |

Never introduce visual complexity that does not serve the selected direction.

### 1.3 Respect Existing Design Language

When working within an existing application:

- Inspect existing layouts, components, styles, and design tokens before making changes.
- Reuse established patterns when they remain effective.
- Improve inconsistencies without unnecessarily redesigning unrelated views.
- Do not replace an established visual identity with a generic component-library aesthetic.

---

## 2. Container & Surface Discipline

### 2.1 No Unnecessary Card Nesting

Never place a decorative card, bordered box, or elevated panel inside another decorative card.

The maximum default visual surface nesting depth is one level.

Functional exceptions are permitted for:

- Form inputs.
- Embedded data tables.
- Maps and charts.
- Interactive editors.
- Popovers and contextual overlays.
- Components that genuinely require independent visual boundaries.

DOM nesting is not visual surface nesting. Do not compromise semantic HTML or component architecture to satisfy this rule.

### 2.2 Earn Every Container

Before introducing a card or panel, determine whether it provides:

- Meaningful content grouping.
- Independent interaction.
- Necessary visual separation.
- A distinct operational or informational purpose.

If none applies, render the content directly on its parent surface.

### 2.3 No Border Saturation

Do not apply a `1px` border to every component, section, card, and list item.

Prefer separation through:

- Whitespace.
- Alignment.
- Typography.
- Surface tonal differences.
- Intentional structural dividers.

Borders should primarily serve functional purposes, including inputs, tables, focus indicators, and structural boundaries.

### 2.4 Elevation Has Meaning

Use shadows only to communicate actual visual layering.

Appropriate uses include dropdowns, floating toolbars, popovers, dialogs, and temporary overlays.

Static content sections should generally remain flat.

Do not combine borders, heavy shadows, tinted backgrounds, and excessive rounding on the same element without a functional reason.

---

## 3. Layout Architecture & Spatial Discipline

### 3.1 Establish a Layout System

Every application must have a deliberate layout architecture.

Define:

- Application shell.
- Navigation region.
- Main content region.
- Contextual action region.
- Optional supporting sidebar.
- Scroll ownership.
- Responsive transition behavior.

Do not position components independently without considering the overall composition.

### 3.2 Intentional Alignment

Use consistent alignment anchors across the interface.

- Align page headings with their associated content.
- Align toolbars with the data they control.
- Align related form fields and labels.
- Align numerical columns according to their data type.
- Avoid arbitrary offsets and inconsistent margins.

Default to left-aligned text for reading, forms, navigation, and operational interfaces.

Center alignment must be intentional, not automatic.

### 3.3 Avoid Mechanical Symmetry

Do not automatically use:

- Three-column feature grids.
- Four identical statistic cards.
- Equal-width sections regardless of content.
- Centered headings for every section.
- Repeated card arrangements across unrelated views.

Let content importance and functional requirements determine layout proportions.

### 3.4 Use Whitespace Strategically

Whitespace should communicate relationships between elements.

Related elements must be closer together than unrelated elements.

Outer page margins should generally exceed internal component spacing.

Avoid both excessive emptiness and unnecessary visual compression.

---

## 4. Sizing, Responsive Bounds & Overflow

### 4.1 Intentional Sizing Contracts

Every major layout region and reusable component must have a predictable sizing strategy.

Use appropriate combinations of:

- `width` and `height`
- `min-width` and `min-height`
- `max-width` and `max-height`
- `minmax()`
- `clamp()`
- Intrinsic sizing
- Aspect ratios
- Container queries

Do not blindly assign all four min/max properties to every element.

Explicit constraints are required wherever unconstrained sizing could cause overflow, collapse, layout instability, or poor readability.

Avoid arbitrary fixed dimensions when intrinsic or fluid sizing is more appropriate.

### 4.2 Protect Content Width

Constrain long-form reading content to approximately `60ch–75ch`, with `65ch` as the preferred default.

Do not apply reading-width constraints to:

- Data tables.
- Maps.
- Charts.
- Dashboards.
- Application workspaces.
- Other content requiring available horizontal space.

### 4.3 Prevent Flex and Grid Overflow

Use appropriate defensive layout rules:

- `min-width: 0` on flexible children containing text or wide content.
- `min-height: 0` on flexible children containing scrollable regions.
- `minmax(0, 1fr)` for grid tracks that must shrink.
- `overflow-wrap: anywhere` for unpredictable identifiers or long strings.

Do not use `overflow: hidden` as a universal solution to broken layouts.

### 4.4 Viewport-Aware Application Shells

Workspace-style applications should use viewport-aware sizing, such as `100dvh`, with clearly defined internal scroll regions.

Document-style websites and public information pages should generally retain natural page scrolling.

Avoid:

- Accidental double scrollbars.
- Multiple competing vertical scroll regions.
- Headers disappearing unintentionally.
- Primary actions becoming inaccessible.
- Content hidden behind fixed navigation.

### 4.5 Responsive Behavior

Responsive design is a change in composition, not merely a reduction in size.

At narrower viewports:

- Collapse secondary navigation when appropriate.
- Reflow content according to priority.
- Convert persistent sidebars into contextual drawers.
- Adapt toolbars without hiding essential actions.
- Preserve access to critical information.
- Allow intentional horizontal scrolling for complex tables.

Never hide essential functionality solely to make a mobile layout appear cleaner.

Test representative viewport widths:

`320px`, `375px`, `768px`, `1024px`, `1440px`, and `1920px`.

Support larger displays when required by the application.

---

## 5. Visual Hierarchy & Interaction Ergonomics

### 5.1 Establish a Primary Focal Point

Each view must have a clearly identifiable primary purpose.

Use typography, placement, scale, contrast, and spacing to establish importance.

Do not make every component visually prominent.

Operational dashboards may contain multiple important indicators, but their relative priority must remain clear.

### 5.2 Primary Action Discipline

Each workflow or action group should have one dominant primary action.

Examples:

- Create.
- Save.
- Submit.
- Confirm.
- Publish.

Secondary actions should use neutral, outline, ghost, or text treatments as appropriate.

Read-only views do not require a primary CTA.

Multiple independent workflows may have their own primary actions, provided they do not create visual competition.

### 5.3 Predictable Action Placement

Use consistent action zones:

- Global navigation: left rail or top navigation.
- Page-level actions: page header.
- Form submission: form footer or sticky action bar.
- Contextual actions: adjacent to the affected content.
- Row-level actions: consistent table action column.
- Destructive actions: separated from routine actions.

Do not scatter unrelated controls across the interface.

### 5.4 Proximity and Context

Controls must appear close to the content they affect.

Examples:

- Search and filters directly above the relevant dataset.
- Map controls within or adjacent to the map.
- Chart controls aligned with the chart header.
- Field validation adjacent to the relevant input.

Avoid isolated control panels that force users to infer relationships.

### 5.5 Interaction Discoverability

Important actions must not depend exclusively on hover.

Provide clear affordances for interactive elements.

Do not make non-interactive content resemble buttons, links, or selectable controls.

---

## 6. Shape, Geometry & Border Radius

### 6.1 Establish a Radius System

Select one geometry system appropriate to the project.

**Technical / Editorial / Data-Dense**

- Small controls: `0–4px`.
- Panels: `0–4px`.
- Dialogs: `4–8px`.

**Standard Product Interface**

- Small controls: `4–6px`.
- Panels: `8px`.
- Dialogs: `8–12px`.

**Brand-Driven Interface**

- Larger radii are permitted when justified by an established visual identity.

Use design tokens rather than arbitrary radius values.

### 6.2 No Blanket Rounding

Do not automatically apply:

- `rounded-xl`
- `rounded-2xl`
- `rounded-3xl`
- `rounded-full`

Pill shapes should be reserved for components whose function or established convention benefits from them, such as switches, selected filter chips, and certain status indicators.

### 6.3 Concentric Geometry

When rounded surfaces are visually nested, maintain consistent geometry.

Preferred relationship:

`innerRadius = max(0, outerRadius - inset)`

Apply this where concentric corners are visually relevant.

---

## 7. Color System & Visual Identity

### 7.1 Grounded Neutral Palette

Default light surfaces:

- Canvas: `#ffffff` or `#fafafa`
- Secondary surface: `#f5f5f4`
- Primary text: `#171717`
- Secondary text: `#525252`

Default dark surfaces:

- Canvas: `#0a0a0a`
- Secondary surface: `#121212`
- Elevated surface: `#181818`
- Primary text: `#fafafa`
- Secondary text: `#a3a3a3`

These values are starting points, not mandatory replacements for an existing brand palette.

### 7.2 Banned Generic AI Palette

Do not default to combinations of:

- Navy or night-blue backgrounds.
- Glowing indigo accents.
- Purple-to-blue gradients.
- Neon cyan highlights.
- Excessive translucent surfaces.

Colors such as `#0f172a` and `#111827` are not inherently prohibited, but must not be used as part of a generic AI aesthetic without contextual justification.

### 7.3 Accent Color Discipline

Use one dominant brand accent for:

- Primary actions.
- Selected navigation.
- Interactive focus.
- Active controls.
- Relevant brand emphasis.

Additional colors are permitted for:

- Semantic states.
- Data visualization.
- Geographic classifications.
- Operational categories.
- Established brand requirements.

Do not confuse decorative colors with semantic colors.

### 7.4 Semantic Color Integrity

Maintain consistent meanings:

- Red: errors, danger, destructive actions.
- Amber: warnings, attention, pending conditions.
- Green: success, healthy or completed states.
- Neutral: inactive, unknown, or informational states.
- Blue or another designated informational color: contextual information.

Never communicate status through color alone.

Pair color with text, shape, icons, or another accessible indicator.

### 7.5 Decorative Effect Restrictions

Do not introduce:

- Decorative mesh gradients.
- Radial background glows.
- Neon text gradients.
- Gratuitous glassmorphism.
- Animated gradient borders.
- Excessive backdrop blur.
- Unnecessary translucent cards.
- Decorative floating particles.

Effects must support the application's identity or functionality, not compensate for weak composition.

---

## 8. Typography & Information Density

### 8.1 Typography Is the Primary Hierarchy Tool

Establish hierarchy using:

- Font size.
- Font weight.
- Line height.
- Letter spacing.
- Vertical rhythm.
- Text contrast.

Do not rely on containers to distinguish every content group.

### 8.2 Controlled Type Scale

Use a deliberate typography scale.

Recommended application UI defaults:

| Role                |              Size |  Weight |
| ------------------- | ----------------: | ------: |
| Supporting metadata |              12px | 400–500 |
| Compact labels      |              13px |     500 |
| Standard body       |           14–16px |     400 |
| Component heading   |           16–18px | 500–600 |
| Section heading     |           18–22px |     600 |
| Page heading        |           24–32px | 600–700 |
| Display metric      | Context-dependent | 500–700 |

Adapt these values for public-facing websites, accessibility requirements, and large-format displays.

Avoid oversized headings that consume operational workspace.

### 8.3 Font Discipline

Use one primary font family by default.

A secondary family is permitted when it serves a distinct editorial, branding, or technical purpose.

Avoid:

- Excessive font weights.
- Unnecessary uppercase labels.
- Overly tight letter spacing.
- Low-contrast microtext.
- Decorative typography in operational interfaces.

### 8.4 Numerical Formatting

Apply `font-variant-numeric: tabular-nums` to aligned numerical data, including:

- Prices.
- Metrics.
- Counts.
- Percentages.
- Timestamps.
- Coordinates.
- Table values.

Use consistent locale-aware formatting.

Display units explicitly where ambiguity is possible.

### 8.5 Density Must Match the Workflow

Support appropriate information density:

- Comfortable for general-purpose and public-facing interfaces.
- Compact for administrative and operational workflows.
- High-density for expert monitoring and analytical workspaces.
- Distance-readable for large-format command centers.

Do not confuse large padding with premium design.

---

## 9. Spacing & Design Tokens

### 9.1 Consistent Spacing Scale

Use a coherent spacing system based on a `4px` foundation.

Recommended scale:

`4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96`

Exceptions must have a clear visual or functional justification.

Avoid arbitrary values repeated throughout the codebase.

### 9.2 Centralized Design Tokens

Define reusable tokens for:

- Backgrounds and surfaces.
- Text colors.
- Semantic colors.
- Accent colors.
- Borders.
- Typography.
- Spacing.
- Radius.
- Elevation.
- Motion.
- Layering.
- Layout dimensions.

Prefer semantic tokens such as:

- `--surface-primary`
- `--surface-secondary`
- `--text-primary`
- `--text-muted`
- `--border-subtle`
- `--accent-primary`
- `--status-danger`
- `--radius-control`
- `--radius-panel`

Avoid scattering raw hexadecimal values and arbitrary utility classes across unrelated components.

### 9.3 Component Consistency

Components with equivalent purposes must share consistent:

- Dimensions.
- Padding.
- Typography.
- Interaction states.
- Border radius.
- Icon sizing.
- Accessibility behavior.

Do not create a new visual variant for every page.

---

## 10. Iconography & Anti-Cliché Rules

### 10.1 Functional Icons Only

Icons must improve:

- Recognition.
- Navigation.
- Interaction affordance.
- Status communication.
- Information scanning.

Do not add icons merely to fill empty space.

### 10.2 Banned AI Clichés

Do not introduce generic decorative imagery such as:

- Sparkles.
- Magic wands.
- Glowing brains.
- Robot heads.
- Abstract neural-network decorations.
- Unrequested AI-powered badges.
- Futuristic holographic effects.

Exceptions require a genuine relationship to the application's subject matter.

### 10.3 No Decorative Icon-in-a-Box Pattern

Do not place decorative icons inside tinted or bordered squares above every card heading.

Functional icon buttons, application launchers, avatars, and meaningful status markers are valid exceptions.

### 10.4 Consistent Icon System

Use one icon family wherever possible.

Maintain consistent stroke widths, optical sizes, alignment, and visual weight.

Recommended application icon sizes:

- Compact: `14–16px`.
- Standard: `18–20px`.
- Prominent functional controls: `24px`.

Icon-only controls must have accessible names and discoverable purposes.

---

## 11. Component-Specific Standards

### 11.1 Buttons

Buttons must communicate action hierarchy clearly.

- Use concise, action-oriented labels.
- Maintain consistent control heights.
- Avoid unnecessary icons when labels are sufficient.
- Provide hover, active, focus-visible, disabled, and loading states.
- Prevent duplicate submissions during asynchronous operations.
- Avoid layout shifts when switching to a loading state.

### 11.2 Forms

Forms must prioritize completion efficiency and error prevention.

- Use persistent labels.
- Do not substitute placeholders for labels.
- Group related fields logically.
- Clearly distinguish required and optional fields.
- Provide contextual helper text only when useful.
- Display validation near the relevant field.
- Preserve entered values when validation fails.
- Warn users before discarding meaningful unsaved changes.

Avoid placing every individual input inside a separate card.

### 11.3 Data Tables

Tables are first-class interface components, not collections of cards.

- Use clear column headers.
- Align numerical values consistently.
- Maintain predictable row heights.
- Provide meaningful sorting and filtering.
- Keep row actions in consistent locations.
- Use subtle row separators.
- Support sticky headers where beneficial.
- Handle long values intentionally.
- Preserve access to essential columns on narrow screens.
- Provide pagination or virtualization for large datasets when appropriate.

Do not convert structured data into decorative cards without a usability reason.

### 11.4 Dialogs and Drawers

Use overlays for focused tasks, not as substitutes for proper navigation.

Dialogs and drawers must:

- Have a clear purpose and title.
- Maintain viewport-aware dimensions.
- Define internal scrolling where needed.
- Keep primary actions accessible.
- Manage keyboard focus correctly.
- Restore focus after dismissal.
- Support predictable dismissal behavior.

Avoid nested modals and excessively long dialog workflows.

### 11.5 Navigation

Navigation must communicate location and available destinations.

- Clearly distinguish the active route.
- Use predictable labels.
- Group destinations logically.
- Avoid excessive decorative indicators.
- Preserve navigation context during related workflows.
- Support keyboard navigation.

Do not add breadcrumbs when the information architecture does not benefit from them.

---

## 12. Dashboards, Analytics & Operational Interfaces

### 12.1 Information Before Decoration

Dashboards must answer meaningful operational or analytical questions.

Every metric, chart, map, or table must have a defined purpose.

Do not generate statistic cards merely to populate a grid.

### 12.2 Metric Presentation

Display metrics with:

- Clear labels.
- Correct units.
- Relevant time periods.
- Appropriate comparison context.
- Consistent numerical formatting.

Do not invent percentage changes, trends, or historical comparisons.

Avoid decorative trend arrows and sparklines when supporting data is unavailable.

### 12.3 Data Visualization Integrity

Select chart types according to the underlying question:

- Line charts for change over time.
- Bar charts for category comparisons.
- Tables for precise values.
- Maps for geographic relationships.
- Stacked charts for meaningful composition comparisons.

Avoid:

- Unnecessary donut charts.
- Decorative gauges.
- Misleading axes.
- Excessive chart colors.
- Fake data presented as real.
- Charts that repeat nearby information without adding insight.

### 12.4 Real-Time Data

For monitoring and operational systems, clearly distinguish:

- Live data.
- Last successfully updated data.
- Stale data.
- Unavailable data.
- Disconnected sources.
- Loading or synchronization states.

Never display a live indicator unless the system can verify the connection or update state.

Do not equate missing data with zero.

### 12.5 Command Center Interfaces

Large-format monitoring displays must prioritize:

- Distance readability.
- Situational awareness.
- Critical status visibility.
- Stable layouts.
- Clear timestamps.
- High-contrast operational indicators.
- Predictable panel refresh behavior.

Do not simply enlarge a desktop dashboard.

Avoid animations and layout shifts that distract operators from important changes.

### 12.6 GIS and Map Interfaces

Maps must remain the primary spatial workspace.

- Keep map controls compact and contextual.
- Prevent overlays from obstructing important geographic information.
- Use meaningful marker symbology.
- Provide legends when classifications require explanation.
- Distinguish selected, hovered, clustered, and inactive features.
- Maintain usable controls across viewport sizes.
- Preserve required map attribution.
- Avoid unnecessary map reinitialization during interface updates.

---

## 13. Application States & Feedback

### 13.1 Mandatory State Coverage

Every data-dependent or interactive component must account for relevant states:

- Initial.
- Loading.
- Success.
- Empty.
- Error.
- Disabled.
- Partial data.
- Permission restricted.
- Offline or disconnected.
- Stale data.

Do not implement only the ideal populated state.

### 13.2 Loading States

Use skeletons when the final content structure is predictable.

Use progress indicators when the operation has measurable progress.

Use spinners for compact, indeterminate operations.

Avoid excessive shimmer effects and full-page loading overlays for localized updates.

Preserve layout stability during loading.

### 13.3 Empty States

An empty state must explain the situation and provide an appropriate next step when one exists.

Distinguish between:

- No records exist.
- No search results match.
- Filters exclude all records.
- Data is unavailable.
- Access is restricted.

Do not add oversized illustrations or unnecessary CTAs to every empty state.

### 13.4 Error States

Error messages must be:

- Understandable.
- Contextual.
- Actionable when recovery is possible.
- Proportionate to the severity of the problem.

Do not expose raw stack traces or internal implementation details to ordinary users.

### 13.5 Notifications

Use feedback mechanisms proportionate to the event.

- Inline feedback for contextual validation.
- Toasts for brief, non-critical confirmations.
- Persistent banners for ongoing conditions.
- Dialogs for consequential decisions.

Critical information must not disappear before users can act on it.

---

## 14. Accessibility & Inclusive Interaction

Target WCAG 2.2 AA as the default accessibility baseline.

### 14.1 Contrast

Maintain appropriate contrast ratios:

- Normal text: at least `4.5:1`.
- Large text: at least `3:1`.
- Relevant non-text interface indicators: at least `3:1`.

Do not sacrifice readability for a muted aesthetic.

### 14.2 Keyboard Accessibility

All interactive functionality must be accessible through appropriate keyboard interaction.

Provide visible `:focus-visible` states.

Do not remove browser focus outlines without supplying an accessible replacement.

Maintain logical tab order.

### 14.3 Semantic Structure

Use semantic HTML wherever possible.

Prefer native buttons, links, inputs, tables, headings, and landmarks over custom substitutes.

Use ARIA only where native semantics are insufficient.

### 14.4 Touch Targets

Aim for touch targets of approximately `44×44px` on touch-oriented interfaces.

Meet applicable accessibility minimums and spacing requirements for compact desktop interfaces.

Visual icon size and interactive target size may differ.

### 14.5 Inclusive Presentation

Support:

- Browser zoom.
- Text resizing.
- Reduced motion preferences.
- Screen readers.
- Keyboard-only interaction.
- Color vision differences.

Do not rely exclusively on color, hover, motion, or visual position to communicate essential information.

---

## 15. Motion & Interaction Feedback

### 15.1 Motion Must Serve a Purpose

Animation is permitted when it communicates:

- State changes.
- Spatial relationships.
- Interaction feedback.
- Overlay transitions.
- Loading progress.

Do not animate elements solely to make the interface feel modern.

### 15.2 Motion Timing

Recommended durations:

- Micro-interactions: `100–150ms`.
- Standard transitions: `150–250ms`.
- Larger overlays: `200–350ms`.

Prefer restrained easing and predictable transitions.

Avoid `transition: all`.

### 15.3 Reduced Motion

Respect `prefers-reduced-motion`.

Disable or simplify non-essential animation for users who request reduced motion.

### 15.4 Layout Stability

Do not animate frequently updating metrics in ways that cause text movement or layout shifts.

Avoid automatic entrance animations on every card, section, or table row.

---

## 16. Content & Interface Copy

### 16.1 No Generic AI Copywriting

Avoid unnecessary phrases such as:

- Welcome to your dashboard.
- Unlock your potential.
- Seamless experience.
- Powerful insights at your fingertips.
- Elevate your workflow.
- Everything you need in one place.
- Next-generation solutions.

Use direct, task-specific language.

### 16.2 Meaningful Labels

Prefer concise and descriptive labels.

Examples:

- Incident Reports.
- Inventory.
- Distribution History.
- Active Personnel.
- Last Updated.
- Pending Verification.

Avoid vague headings that do not identify the underlying content.

### 16.3 Content Integrity

Never invent:

- Operational statistics.
- User testimonials.
- Performance metrics.
- Status indicators.
- Historical records.
- Organizations or affiliations.
- Functional capabilities.

Mock data must be clearly identified and isolated from production data.

### 16.4 Localization

Respect the application's configured language, locale, date formats, numerical conventions, and terminology.

Do not introduce mixed-language interface labels without an established convention.

---

## 17. Frontend Engineering Discipline

### 17.1 Component Libraries Are Tools, Not Design Systems

Do not treat the default appearance of Shadcn UI, Material UI, Bootstrap, Tailwind component templates, or similar libraries as the finished product.

Adapt components to the application's design tokens, information architecture, and interaction requirements.

### 17.2 Preserve Functionality

When improving an existing interface, preserve:

- Business logic.
- API contracts.
- Authentication and authorization.
- Validation rules.
- Data relationships.
- Routing.
- Existing user workflows.
- Accessibility behavior.

Do not replace working functionality with static placeholders.

Do not remove existing features simply because they complicate the visual design.

### 17.3 Avoid Unnecessary Dependencies

Do not install additional libraries when existing project capabilities can satisfy the requirement.

Prefer native browser features and established project dependencies.

Do not introduce a new framework solely to redesign a component.

### 17.4 Performance-Aware Implementation

Avoid:

- Unnecessary component re-renders.
- Expensive decorative effects.
- Excessive DOM nesting.
- Unoptimized images.
- Unnecessary client-side computation.
- Repeated initialization of maps or charts.
- Large datasets rendered without appropriate optimization.

Use lazy loading, pagination, virtualization, caching, and memoization where justified by actual performance requirements.

### 17.5 Maintainable Styling

Avoid:

- Excessive arbitrary utility values.
- Repeated inline styles.
- Unnecessary `!important`.
- Magic numbers.
- Uncontrolled z-index escalation.
- Duplicate component implementations.
- CSS overrides that depend on fragile DOM structures.

Prefer reusable primitives, semantic tokens, and predictable component APIs.

---

## 18. Explicitly Forbidden Default Patterns

Unless justified by a specific functional or established brand requirement, do not generate:

- Cards inside decorative cards.
- Borders around every element.
- Identical statistic-card grids on every dashboard.
- Decorative icon containers above headings.
- Excessive pill-shaped components.
- Generic purple and blue gradient themes.
- Neon glows.
- Unnecessary glassmorphism.
- Oversized hero sections in administrative applications.
- Excessive whitespace in operational interfaces.
- Floating navigation without functional justification.
- Decorative charts with meaningless data.
- Fake live indicators.
- Unrequested AI branding.
- Repeated marketing-style eyebrow labels.
- Unnecessary badges on ordinary content.
- Hover-only essential actions.
- Tiny, low-contrast metadata.
- Hardcoded layouts that break at narrow widths.
- Placeholder functionality presented as completed implementation.

Do not introduce a forbidden pattern simply because it is common in generated interfaces or component-library examples.

---

## 19. Mandatory Implementation Workflow

Before modifying an interface:

1. Inspect the existing project structure.
2. Identify the current design language and reusable components.
3. Understand the primary user workflow.
4. Identify actual usability and layout problems.
5. Establish the appropriate visual hierarchy.
6. Determine responsive behavior and scroll ownership.
7. Identify required application states.
8. Implement using existing architectural conventions.
9. Verify functionality and accessibility.
10. Review the final visual result.

Do not begin by arbitrarily selecting colors, generating cards, or replacing the entire layout.

For small changes, apply this workflow proportionately.

---

## 20. Mandatory Pre-Output Self-Audit

Before delivering UI code or declaring an interface complete, verify the following.

### Visual Design

- [ ] The interface has a coherent visual identity.
- [ ] Visual hierarchy reflects information importance.
- [ ] No unnecessary card nesting exists.
- [ ] Borders and shadows have functional purposes.
- [ ] Typography and spacing are consistent.
- [ ] No generic AI decorative patterns remain.
- [ ] Color usage is intentional and accessible.

### Layout & Responsiveness

- [ ] Major regions have predictable sizing behavior.
- [ ] Flexible children can shrink correctly.
- [ ] Scroll ownership is intentional.
- [ ] No unintended horizontal overflow exists.
- [ ] Content remains accessible at narrow viewports.
- [ ] Headers and essential actions remain reachable.
- [ ] Long and unpredictable content is handled.

### Interaction & Accessibility

- [ ] Primary actions are clearly identifiable.
- [ ] Secondary actions do not compete unnecessarily.
- [ ] Destructive actions are appropriately separated.
- [ ] Keyboard navigation is supported.
- [ ] Focus indicators are visible.
- [ ] Relevant contrast requirements are satisfied.
- [ ] Essential actions do not depend on hover.

### Data & Application States

- [ ] Loading states are implemented.
- [ ] Empty states are meaningful.
- [ ] Error states are actionable.
- [ ] Missing data is not represented as zero.
- [ ] Real-time indicators reflect actual system conditions.
- [ ] Mock data is not presented as production data.

### Engineering

- [ ] Existing functionality remains intact.
- [ ] Existing architectural conventions are respected.
- [ ] Components and tokens are reused appropriately.
- [ ] No unnecessary dependencies were introduced.
- [ ] No obvious performance regressions were introduced.
- [ ] Relevant tests, builds, and type checks pass when available.

When browser or visual inspection tools are available, inspect the rendered interface at representative viewport sizes.

Do not claim visual verification, successful builds, accessibility compliance, or completed testing unless those checks were actually performed.

If verification is unavailable, explicitly identify the unverified areas.

---

## 21. Definition of Done

An interface is not complete merely because it renders successfully.

It is complete when it is:

- Functionally correct.
- Visually coherent.
- Responsive.
- Accessible.
- Contextually appropriate.
- Efficient to operate.
- Resilient to real-world data.
- Consistent with the existing application.
- Maintainable by other developers.

**The objective is not to make every interface look minimal. The objective is to make every design decision intentional.**

When in doubt, remove unnecessary decoration, strengthen hierarchy, improve alignment, preserve functionality, and make the user's next action clearer.
