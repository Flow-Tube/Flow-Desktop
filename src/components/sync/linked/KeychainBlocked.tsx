import type { KeychainProblem } from "../../../lib/api/linked";
import { getString } from "../../../lib/i18n/index";
import { keychainCopy, keychainPlatform } from "../../../lib/keychainCopy";
import { useLinkedDevicesStore } from "../../../store/useLinkedDevicesStore";
import { Button } from "../../ui/Button";
import { Card } from "./Card";
import { ConfirmedAction } from "./ConfirmedAction";

/** Shown while the keychain hasn't given this device's keys, with what to do about it on this system. */
export function KeychainBlocked({ problem, sandboxed }: { problem: KeychainProblem; sandboxed?: boolean }) {
  const { retryKeychain, busy } = useLinkedDevicesStore();
  const copy = keychainCopy(problem, keychainPlatform(sandboxed));
  return (
    <Card title={getString(copy.title)} subtitle={getString(copy.body)}>
      {problem === "keysMissing" ? (
        <ConfirmedAction action="forget" label={getString("linked_forget")} confirm={getString("linked_forget_confirm")} />
      ) : (
        <Button className="self-start" disabled={busy} onClick={() => void retryKeychain()}>
          {getString("linked_retry")}
        </Button>
      )}
    </Card>
  );
}
