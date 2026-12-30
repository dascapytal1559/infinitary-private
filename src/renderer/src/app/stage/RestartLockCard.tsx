import type { RestartLock } from "@shared/channels/secrets";
import * as m from "@shared/i18n/messages.generated";
import { tssCommand } from "@shared/secretSeal";
import { SECRETS_KEYRING_WORDS } from "@shared/secrets";
import { type CSSProperties, useEffect, useState } from "react";
import { Button } from "../../design";
import { ResponseCard } from "../../design/cards/ResponseCard";
import { AdminStep } from "../../devices/AdminStep";
import { changesOff, changesOffWords, isView } from "../../devices/viewWords";
import { KeyringPasswordForm, sealNotice } from "../../settings/KeyringPasswordForm";
import { PasswordFreeLine } from "../../settings/PasswordFreeLine";
import { LABEL_GAP, ROW_GAP } from "../../settings/settingRows";
import { useShellStore } from "../store";
import "../../settings/secrets.css";

type TpmResult = "manual" | "granted";

function TpmStep({
  id,
  computer,
  user,
  result,
  setResult,
}: Pick<RestartLock, "id" | "computer"> & {
  user: string;
  result: TpmResult | undefined;
  setResult: (result: TpmResult) => void;
}) {
  if (result === "granted") return <div role="status">{m.secretsSealGranted({ computer })}</div>;
  return (
    <>
      {!result && (
        <>
          <PasswordFreeLine
            lead={m.secretsSealAccess({ computer, user })}
            line={tssCommand(user)}
            control={
              <AdminStep
                source={{ kind: "restart", card: id, tpmUser: user }}
                completed={() => setResult("granted")}
              />
            }
          />
          <div>
            <Button type="button" size="sm" variant="secondary" onClick={() => setResult("manual")}>
              {m.cardRequiredActionTerminalIRanIt()}
            </Button>
          </div>
        </>
      )}
      <div role="status">{m.secretsSealRestart({ computer })}</div>
    </>
  );
}

/** The field belongs to this window, never to a card document, draft or reply. */
export function RestartLockCard({ lock, onDrawn }: { lock: RestartLock; onDrawn: () => void }) {
  const { computer } = lock;
  const mac = useShellStore((s) => s.thisMac);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const user = lock.setup?.kind === "tss" ? lock.setup.user : undefined;
  const [tpm, setTpm] = useState<{ step: string; result: TpmResult } | null>(null);
  const tpmStep = `${lock.id}:${user}`;
  const tpmResult = tpm?.step === tpmStep ? tpm.result : undefined;
  const drawsTpm = user !== undefined && !changesOff(mac) && !(isView(mac) && mac.controlOff);
  const opens = lock.seal !== "no-copy" && lock.seal !== "unavailable";
  const takesPassword = opens && lock.takesPassword && !(isView(mac) && changesOff(mac));
  // Like any card, it is a decision only while something on it can be pressed.
  const asks = takesPassword || (drawsTpm && !tpmResult);
  useEffect(onDrawn, [onDrawn]);
  return (
    <ResponseCard
      kind={asks ? "decision" : "note"}
      level={asks ? "high" : "normal"}
      title={m.secretsRestartTitle({ computer })}
      width="100%"
      minHeight={0}
    >
      <div
        className="fm-secrets"
        style={
          {
            "--secret-label-gap": LABEL_GAP,
            "--secret-row-gap": ROW_GAP,
            display: "grid",
            gap: ROW_GAP,
          } as CSSProperties
        }
      >
        <div>{m.secretsRestartWaiting()}</div>
        {lock.setup?.kind === "libraries" ? (
          <div>{m.secretsSealPackages({ computer, packages: lock.setup.packages })}</div>
        ) : (
          sealNotice(lock.seal) && <div>{sealNotice(lock.seal)}</div>
        )}
        {lock.setup?.kind === "restart" && (
          <div role="status">{m.secretsSealGranted({ computer })}</div>
        )}
        {drawsTpm && (
          <TpmStep
            key={tpmStep}
            id={lock.id}
            computer={computer}
            user={user}
            result={tpmResult}
            setResult={(result) => setTpm({ step: tpmStep, result })}
          />
        )}
        {!opens ? null : !lock.takesPassword ? (
          <div>{m.secretsRestartThere({ computer })}</div>
        ) : !takesPassword && isView(mac) ? (
          <div role="status">{changesOffWords(mac)}</div>
        ) : (
          <>
            <KeyringPasswordForm
              there={computer}
              key={lock.seal ?? "unlock"}
              create={false}
              recover={lock.seal === "recover"}
              busy={busy}
              onSend={async (password) => {
                setBusy(true);
                setMessage(null);
                try {
                  const view = await window.infinitary.secrets.action({ kind: "unlock", password });
                  setMessage(view.message ?? null);
                } catch {
                  setMessage(SECRETS_KEYRING_WORDS.unanswered(computer));
                } finally {
                  setBusy(false);
                }
              }}
            />
            {message && <div role="status">{message}</div>}
          </>
        )}
      </div>
    </ResponseCard>
  );
}
