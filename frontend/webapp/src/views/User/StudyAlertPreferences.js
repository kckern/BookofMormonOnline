import { useEffect, useRef, useState } from "react";
import { Alert } from "reactstrap";
import ToggleSwitch from "../_Common/ToggleSwitch";
import { label } from "src/models/Utils";
import labelOr from "src/views/Home/tiles/_ds/labelOr";
import {
  applyStudyAlertPatch,
  fetchStudyAlertPrefs,
  saveStudyAlertPrefs,
} from "src/models/studyAlerts";
import "./StudyAlertPreferences.css";

// Study-group "started studying" alerts (spec 2026-11-30 §5.4). Share defaults
// OFF (an explicit opt-in, with the disclosure beside it); Receive defaults ON
// and exposes nothing. Per-group mutes list the caller's eligible groups.
// New label keys fall back to English through labelOr until their rows exist:
// study_alerts_title, study_alerts_share, study_alerts_receive,
// study_alerts_mute_group, study_alerts_disclosure, study_alerts_groups.

export const STUDY_ALERT_COPY = {
  title: () => labelOr("study_alerts_title", "Study alerts"),
  share: () => labelOr("study_alerts_share", "Let my private groups know when I start studying"),
  receive: () => labelOr("study_alerts_receive", "Notify me when group members start studying"),
  disclosure: () => labelOr(
    "study_alerts_disclosure",
    "Members of your private study groups will see when you start studying and what you are reading. They can already see this in the group bar while you are online.",
  ),
  groups: () => labelOr("study_alerts_groups", "Mute study alerts for a group"),
  mute: (name) => labelOr("study_alerts_mute_group", "Mute study alerts for $1", [name]),
};

function Row({ id, text, value, onChange, disabled, children }) {
  return (
    <div className="studyAlerts-row">
      <label className="studyAlerts-label" htmlFor={id}>
        <span className="studyAlerts-text">{text}</span>
        <ToggleSwitch
          id={id}
          onText={label("on")}
          offText={label("off")}
          onChange={onChange}
          value={value}
          disabled={disabled}
        />
      </label>
      {children}
    </div>
  );
}

export default function StudyAlertPreferences({ token }) {
  const [prefs, setPrefs] = useState(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    fetchStudyAlertPrefs(token)
      .then((p) => mounted.current && setPrefs(p))
      .catch(() => mounted.current && setError(true));
    return () => { mounted.current = false; };
  }, [token]);

  // Optimistic: apply locally, roll back on failure, adopt the server's answer on success.
  const save = async (patch) => {
    const before = prefs;
    setPrefs(applyStudyAlertPatch(before, patch));
    setError(false);
    setBusy(true);
    try {
      const after = await saveStudyAlertPrefs(token, patch);
      if (mounted.current) setPrefs(after);
    } catch (_e) {
      if (mounted.current) { setPrefs(before); setError(true); }
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  if (!prefs) {
    return error ? (
      <section className="studyAlerts" aria-labelledby="study-alerts-title">
        <hr />
        <h5 className="title" id="study-alerts-title">{STUDY_ALERT_COPY.title()}</h5>
        <Alert color="warning">{label("error")}</Alert>
      </section>
    ) : null;
  }

  const groups = prefs.groups || [];
  return (
    <section className="studyAlerts" aria-labelledby="study-alerts-title">
      <hr />
      <h5 className="title" id="study-alerts-title">{STUDY_ALERT_COPY.title()}</h5>
      {error && <Alert color="warning" role="alert">{label("error")}</Alert>}
      <Row
        id="studyAlertsShare"
        text={STUDY_ALERT_COPY.share()}
        value={prefs.share}
        disabled={busy}
        onChange={() => save({ share: !prefs.share, prompted: true })}
      >
        <p className="studyAlerts-disclosure" id="studyAlertsShareDisclosure">{STUDY_ALERT_COPY.disclosure()}</p>
      </Row>
      <Row
        id="studyAlertsReceive"
        text={STUDY_ALERT_COPY.receive()}
        value={prefs.receive}
        disabled={busy}
        onChange={() => save({ receive: !prefs.receive })}
      />
      {groups.length > 0 && (
        <fieldset className="studyAlerts-groups">
          <legend>{STUDY_ALERT_COPY.groups()}</legend>
          {groups.map((g) => (
            <Row
              key={g.channelUrl}
              id={`studyAlertsMute-${g.channelUrl}`}
              text={<><span className="visually-hidden">{STUDY_ALERT_COPY.mute(g.name)}</span><span aria-hidden="true">{g.name}</span></>}
              value={!!g.muted}
              disabled={busy}
              onChange={() => save({ channelUrl: g.channelUrl, muted: !g.muted })}
            />
          ))}
        </fieldset>
      )}
      <hr />
    </section>
  );
}
