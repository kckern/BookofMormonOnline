import { useEffect, useRef, useState } from "react";
import SweetAlert from "react-bootstrap-sweetalert";
import QRCode from "react-qr-code";
import { useMessenger } from "src/contexts/MessengerContext";
import { md5hash, label } from "src/models/Utils";
import labelOr from "src/views/Home/tiles/_ds/labelOr";
import { generateGroupHash } from "../../Study/StudyGroupSelect";
import useModalA11y from "../useModalA11y";
import "../Style.scss";

function profileId(value) {
  const text = value.trim();
  if (/^@[^\s/]+$/.test(text)) return md5hash(text.slice(1));
  if (/^[a-f0-9]{32}$/i.test(text)) return text.toLowerCase();
  try {
    const url = new URL(text, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    return url.pathname.match(/^\/home\/profile\/([a-f0-9]{32})\/?$/i)?.[1].toLowerCase();
  } catch {
    return null;
  }
}

export default function InviteLinkModal() {
  const messenger = useMessenger();
  const [group, setGroup] = useState(null);
  useEffect(() => {
    const open = event => setGroup(event.studyGroup);
    window.addEventListener("showInviteLink", open);
    return () => window.removeEventListener("showInviteLink", open);
  }, []);
  useEffect(() => setGroup(null), [messenger]);
  if (!group) return null;
  return <InviteDialog key={group.url} group={group} messenger={messenger} close={() => setGroup(null)} />;
}

function InviteDialog({ group, messenger, close }) {
  const [hash, setHash] = useState(null);
  const [recipient, setRecipient] = useState("");
  const [pending, setPending] = useState(false);
  const [invited, setInvited] = useState(false);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const input = useRef(null);
  const targeted = group.customType === "private";
  const permitted = !targeted || group.myRole === "operator" || group.metadata?.membersCanInvite === true;
  const title = labelOr("invite_link", "Invite a reader");
  useModalA11y(true, { onClose: close, label: title, initialFocusRef: input });

  useEffect(() => {
    if (!permitted) return;
    let current = true;
    async function load() {
      const data = await group.getMetaData(["hash"]);
      if (!current) return;
      if (data?.hash && data.hash !== "null") setHash(data.hash);
      else {
        const result = await generateGroupHash(group);
        if (current) setHash(result?.hash || "");
      }
    }
    load().catch(() => { if (current) setHash(""); });
    return () => { current = false; };
  }, [group, permitted]);

  const send = async event => {
    event.preventDefault();
    const id = profileId(recipient);
    if (!id || pending || !hash) return;
    setPending(true);
    setFailed(false);
    try {
      const result = await messenger.inviteMembers(group, [id]);
      if (result?.messengerInviteMembers) setInvited(true);
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  };

  const link = window.location.origin + "/invite/" + hash;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      const code = document.querySelector(".study-invite code");
      if (!code) return;
      const range = document.createRange();
      range.selectNodeContents(code);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      setCopied(!!document.execCommand?.("copy"));
    }
  };

  return <SweetAlert customClass="sweet-alert-modal study-invite" show title={title}
    onConfirm={close} confirmBtnText="Close" confirmBtnCssClass="model-confirm-btn-css-class">
    {!permitted ? <p role="alert">Ask a group operator to send an invitation.</p>
      : hash === null ? <p role="status">{label("loading")}</p>
      : !hash ? <p role="alert">Could not load an invitation link.</p>
      : targeted && !invited ? (
        <form onSubmit={send} onKeyDown={event => event.stopPropagation()}>
          <p>Enter the @username shown on your friend’s profile, their reader ID or a profile link.</p>
          <label htmlFor="invite-profile">Username, reader ID or profile link</label>
          <input id="invite-profile" className="form-control" ref={input} value={recipient} disabled={pending}
            onChange={event => { setRecipient(event.target.value); setFailed(false); }} />
          {failed && <p role="alert">Could not invite this reader. Check the ID and try again.</p>}
          <button className="btn btn-primary" disabled={pending || !profileId(recipient)} type="submit">
            {pending ? "Sending…" : "Send invitation"}
          </button>
        </form>
      ) : (
        <div className="linkContainer">
          {targeted && <p role="status">Invitation sent. Only the invited account can accept this link.</p>}
          {group.customType === "public" && <p>Readers can request approval using this link.</p>}
          <code>{link}</code>
          <QRCode value={link} size={140} />
          <div><button className="btn btn-primary" type="button" onClick={copy}>
            {copied ? labelOr("copied_to_clipboard", "Copied") : "Copy link"}
          </button></div>
        </div>
      )}
  </SweetAlert>;
}
