// content-check: data (CSS values for Clerk's form, no words)
import type { Theme } from '@ongem/design-system';

/**
 * Clerk's appearance from the active theme's tokens, so every Clerk form (sign in, sign up, their factor and code steps,
 * pending-session tasks, the account dialog) follows the theme switcher, light, dark and Arabic.
 *
 * `embedded` is for a form placed on one of our pages: the page is the frame, so Clerk draws no card, shadow, border or
 * grey footer of its own (one card per screen, design v7). The account dialog is not embedded and keeps one card.
 */
export function clerkAppearance(theme: Theme, opts: { embedded?: boolean } = {}) {
  const { color, typography, radius, shadow } = theme;
  const heading = color.text.heading ?? color.text.primary;
  const controlRadius = `${radius.control ?? radius.md}px`;
  const display = { fontFamily: typography.display.family, fontWeight: typography.display.weight };
  const strong = typography.bodyStrong.weight;
  const flat = { background: 'transparent', backgroundColor: 'transparent', boxShadow: 'none', border: 'none' };
  const primaryButton = {
    height: '44px',
    borderRadius: controlRadius,
    backgroundColor: color.action.primaryBg,
    backgroundImage: 'none',
    color: color.action.primaryText,
    border: 'none',
    boxShadow: shadow.primary ?? 'none',
    fontFamily: typography.body.family,
    fontSize: `${typography.scale.sm}px`,
    fontWeight: strong,
    textTransform: 'none',
    letterSpacing: 'normal',
    '&::after': { display: 'none' },
    '&:hover, &:focus': { backgroundColor: color.action.primaryHoverBg, backgroundImage: 'none' },
    '&:active': { backgroundColor: color.action.primaryPressedBg ?? color.action.primaryHoverBg },
    '&:focus-visible': { outline: `2px solid ${color.border.focus}`, outlineOffset: '2px' },
  };
  const secondaryButton = {
    height: '44px',
    borderRadius: controlRadius,
    backgroundColor: color.action.secondaryBg,
    color: color.action.secondaryText,
    border: `1px solid ${color.border.control ?? color.action.secondaryBorder}`,
    boxShadow: 'none',
    fontWeight: strong,
    '&:hover': { backgroundColor: color.action.secondaryHoverBg ?? color.surface.sunken },
  };
  return {
    variables: {
      colorPrimary: color.action.primaryBg,
      colorPrimaryForeground: color.action.primaryText,
      colorBackground: color.surface.card,
      colorInput: color.surface.card,
      colorInputForeground: color.text.primary,
      colorForeground: color.text.primary,
      colorMuted: color.surface.sunken,
      colorMutedForeground: color.text.secondary,
      colorNeutral: color.text.primary,
      colorBorder: color.border.strong,
      colorRing: color.border.focus,
      colorShadow: color.brand.deep,
      colorModalBackdrop: color.brand.deep,
      colorDanger: color.status.failure,
      colorSuccess: color.status.success,
      colorWarning: color.status.pending,
      fontFamily: typography.body.family,
      fontFamilyButtons: typography.body.family,
      fontSize: `${typography.scale.sm}px`,
      borderRadius: controlRadius,
    },
    elements: {
      rootBox: opts.embedded ? 'og-signin__clerk' : 'og-clerk',
      cardBox: opts.embedded
        ? { ...flat, width: '100%', maxWidth: 'none', borderRadius: 0, overflow: 'visible' }
        : {
            boxShadow: shadow.raised,
            border: `1px solid ${color.border.default}`,
            borderRadius: `${radius.panel ?? radius.lg}px`,
          },
      card: opts.embedded ? { ...flat, padding: 0, gap: '20px' } : { boxShadow: 'none', border: 'none' },
      header: { gap: '6px' },
      headerTitle: { ...display, fontSize: `${typography.scale.xl}px`, letterSpacing: '-0.02em', color: heading },
      headerSubtitle: { color: color.text.secondary },
      main: { gap: '20px' },
      form: { gap: '18px' },
      formFieldLabel: { color: color.text.primary, fontWeight: strong, fontSize: `${typography.scale.sm}px` },
      formFieldLabelRow: { marginBottom: '6px' },
      formFieldInput: 'og-clerk-input',
      formFieldInputShowPasswordButton: { color: color.text.secondary },
      formFieldHintText: { color: color.text.secondary },
      formFieldErrorText: { color: color.status.failureText ?? color.status.failure },
      formFieldAction: { color: color.text.link, fontWeight: strong },
      otpCodeFieldInput: 'og-clerk-input og-clerk-otp',
      phoneInputBox: 'og-clerk-input',
      formButtonPrimary: primaryButton,
      buttonArrowIcon: { display: 'none' },
      formButtonReset: { color: color.text.link, fontWeight: strong },
      socialButtonsBlockButton: secondaryButton,
      socialButtonsBlockButtonText: { fontWeight: strong },
      dividerLine: { backgroundColor: color.border.default },
      dividerText: { color: color.text.secondary },
      alternativeMethodsBlockButton: secondaryButton,
      backLink: { color: color.text.link },
      identityPreview: {
        borderRadius: controlRadius,
        border: `1px solid ${color.border.default}`,
        backgroundColor: color.surface.sunken,
      },
      identityPreviewText: { color: heading },
      identityPreviewEditButton: { color: color.text.link },
      alert: { borderRadius: controlRadius },
      footer: opts.embedded
        ? { ...flat, backgroundImage: 'none', padding: 0, marginTop: '4px', '& > div': { padding: 0 } }
        : { background: color.surface.sunken, backgroundImage: 'none' },
      footerItem: { justifyContent: 'flex-start' },
      footerAction: { justifyContent: 'flex-start', padding: 0 },
      footerActionText: { color: color.text.secondary, fontSize: `${typography.scale.sm}px` },
      footerActionLink: { color: color.text.link, fontWeight: strong, fontSize: `${typography.scale.sm}px` },
      footerPages: { justifyContent: 'flex-start' },
      navbar: { background: color.surface.sunken },
      navbarButton: { color: color.text.primary },
      profileSectionTitleText: display,
      badge: { borderRadius: `${radius.pill}px` },
      organizationSwitcherTrigger: { borderRadius: controlRadius, color: color.text.primary },
      organizationSwitcherPopoverCard: {
        border: `1px solid ${color.border.default}`,
        boxShadow: shadow.raised,
        borderRadius: `${radius.lg}px`,
      },
      userButtonPopoverCard: {
        border: `1px solid ${color.border.default}`,
        boxShadow: shadow.raised,
        borderRadius: `${radius.lg}px`,
      },
      modalContent: { borderRadius: `${radius.panel ?? radius.lg}px` },
    },
  };
}
