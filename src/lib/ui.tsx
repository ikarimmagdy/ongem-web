import { Modal as DsModal, type ModalProps } from '@ongem/design-system';

/**
 * FA-033: every dialog of the founder web leaves the page behind it inert, so no shortcut, floating button or panel can
 * take focus or open over it. Otherwise the design system's own dialog (`hideTitle`, `closeLabel`).
 */
export function Modal(props: ModalProps) {
  return <DsModal inertPage {...props} />;
}

export { Skeleton, Table } from '@ongem/design-system';
