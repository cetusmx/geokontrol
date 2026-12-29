export function DecisionNotice({
  notice,
}: {
  notice: { variant: 'ok' | 'danger'; text: string } | null;
}) {
  if (!notice) return null;
  return (
    <div
      role={notice.variant === 'ok' ? 'status' : 'alert'}
      className={`rounded-[8px] border px-3 py-2 text-[12.5px] ${
        notice.variant === 'ok'
          ? 'border-[var(--ok-fg)] bg-[var(--ok-bg)] text-[var(--ok-fg)]'
          : 'border-[var(--danger-fg)] bg-[var(--danger-bg)] text-[var(--danger-fg)]'
      }`}
    >
      {notice.text}
    </div>
  );
}

export function CorrectionCitationBox({
  formCitedTitle,
  formCitedMeta,
}: {
  formCitedTitle: string | null;
  formCitedMeta: string | null;
}) {
  if (!formCitedTitle) return null;
  return (
    <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-2.5 text-[12.5px]">
      <strong>Esta decisión corrige a:</strong> {formCitedTitle}
      {formCitedMeta ? ` · ${formCitedMeta}` : ''}. La decisión anterior no se edita
      ni se borra; la nueva la cita y queda con su propio historial.
    </div>
  );
}

function PublishConfirm({
  busy,
  onConfirm,
  onCancel,
}: {
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      role="status"
      className="rounded-[8px] border border-[var(--warn-fg)] bg-[var(--warn-bg)] px-3 py-2 text-[12.5px] text-[var(--warn-fg)]"
    >
      <strong>
        Al publicar, la decisión queda inmutable: no se edita ni se borra.
      </strong>{' '}
      Una corrección posterior exige una decisión nueva que cite esta.
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onConfirm}
          className="gk-focus rounded-[8px] border border-[var(--primary)] bg-[var(--primary)] px-2.5 py-1 text-[12px] font-semibold text-[var(--primary-fg)] disabled:opacity-55"
        >
          {busy ? 'Publicando…' : 'Confirmar publicación'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className="gk-focus rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-semibold"
        >
          Volver
        </button>
      </div>
    </div>
  );
}

export function FormPublishConfirm({
  saving,
  publishFromForm,
  setConfirmPublish,
}: {
  saving: boolean;
  publishFromForm: () => Promise<void>;
  setConfirmPublish: (value: boolean) => void;
}) {
  return (
    <PublishConfirm
      busy={saving}
      onConfirm={() => void publishFromForm()}
      onCancel={() => setConfirmPublish(false)}
    />
  );
}

export function DrawerPublishConfirm({
  detailBusy,
  detailId,
  publishFromDrawer,
  setDetailConfirmPublish,
}: {
  detailBusy: boolean;
  detailId: string;
  publishFromDrawer: (id: string) => Promise<void>;
  setDetailConfirmPublish: (value: boolean) => void;
}) {
  return (
    <PublishConfirm
      busy={detailBusy}
      onConfirm={() => void publishFromDrawer(detailId)}
      onCancel={() => setDetailConfirmPublish(false)}
    />
  );
}

export function ImmutableNotice() {
  return (
    <div className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-[12px]">
      Una decisión publicada es inmutable: no se edita ni se borra; una corrección
      exige una decisión nueva que cite la anterior.
    </div>
  );
}
