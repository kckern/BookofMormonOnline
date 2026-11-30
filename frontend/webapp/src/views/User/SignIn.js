import "./User.css";
import { useState } from "react";
import { Button, Alert, Input, InputGroupText, InputGroup, Label } from "reactstrap";

import { SignUp } from "./SignUp.js"
import { label } from "src/models/Utils";

import BoMOnlineAPI from "src/models/BoMOnlineAPI";
import SocialSignIn from "./SocialSignIn";
import "./SignIn.css"
import { Spinner } from "../_Common/Loader";
import { useAppController } from "src/contexts/AppControllerContext";
import AccountRecovery from "./AccountRecovery";




export default function SignIn() {
  const appController = useAppController();

  const [signUp, setSignUp] = useState(false);
  const [message, setMessage] = useState(null);
  const [loadingButton, setLoadingButton] = useState(false);
  const [loading, setLoading] = useState(false);
  const [, setNoSignUp] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(null);

  const loginwithpassword = (setMessage, setBtnLoading) => {

    let username = document.getElementById("username").value;
    let password = document.getElementById("password").value;
    let token = localStorage.getItem("token");
    setBtnLoading(true);
    BoMOnlineAPI({ signin: { username, password, token } }).then(results => {

      setBtnLoading(false);
      if (!results?.signin?.isSuccess) {
        setMessage(results?.signin?.msg);
      }
      else if (results?.signin) {
        appController.functions.processSignIn({ user: results?.signin });
      }
      else {
        setMessage("could_not_login");
      }

    }).catch(e => {
      // a network failure must not leave the form disabled (the user could not retry without a reload)
      setBtnLoading(false);
      setMessage("could_not_login");
    });
  }

  if (signUp) return (<div className="signUpWrapper"><SignUp username={signUp} cancel={() => setSignUp(false)} /></div>)
  if (recoveryMode) return <AccountRecovery mode={recoveryMode} cancel={() => setRecoveryMode(null)} />;
  if(loading) return <Spinner/>
  return <>
      <div className="loginGroup">
        <h5>{label("password_login")}</h5>
        {/* Visually hidden labels: the placeholder disappears once the user types, and the emoji
            addons carry no name, so each field needs a real programmatic label. */}
        <InputGroup>
            <InputGroupText aria-hidden="true">
              👤
            </InputGroupText>
          <Label for="username" className="visually-hidden">{label("username")}</Label>
          <Input placeholder={label("username")} type="text" disabled={loadingButton} onChange={() => setNoSignUp(true)}
            id="username"
            onKeyUp={(e) => {
              if (e.key === "Enter") loginwithpassword(setMessage, setLoadingButton)
            }} />
        </InputGroup>
        <InputGroup>
            <InputGroupText aria-hidden="true">
              🔑
            </InputGroupText>
          <Label for="password" className="visually-hidden">{label("password")}</Label>
          <Input
            id="password"
            placeholder={label("password")}
            onChange={() => setNoSignUp(true)}
            type="password"
            disabled={loadingButton}
            autoComplete="off"
            aria-invalid={message ? "true" : undefined}
            aria-describedby={message ? "signin-error" : undefined}
            onKeyUp={(e) => {
              if (e.key === "Enter") loginwithpassword(setMessage, setLoadingButton)
            }}
          />
        </InputGroup>
        <div className="Login">
          <Button className={"login"} disabled={loadingButton} onClick={() => loginwithpassword(setMessage, setLoadingButton)}>{label(loadingButton ? "logging_in" : "login")}</Button>
          <Button  className={"login"} onClick={e => setSignUp(document.getElementById("username").value || true)} >{label("signup")}</Button>
        </div>
        <div>
          <Button color="link" onClick={() => setRecoveryMode("password")}>{label("forgot_password")}</Button>
          <Button color="link" onClick={() => setRecoveryMode("username")}>{label("forgot_username")}</Button>
        </div>
        {message ? <Alert id="signin-error" color="danger" fade={true}>⚠️ {label(message)}</Alert> : null}
      </div>

    <SocialSignIn cancel={() => { }} setLoading={setLoading} /></>
}
//{process.env.GOOGLE_CLIENTID}  {process.env.FACEBOOK_APPID}
