import "./User.css";
import { useState } from "react";
import { Link } from 'react-router-dom';
import { Button, Alert, Input, InputGroupText, InputGroup, Label } from "reactstrap";
import labelOr from "src/views/Home/tiles/_ds/labelOr";
import { label } from "src/models/Utils";
import { analytics, GOALS } from "../../models/analytics/index.js";
import BoMOnlineAPI, { fbPixel } from "src/models/BoMOnlineAPI";
import ReactPixel from 'react-facebook-pixel';
import { useAppController } from "src/contexts/AppControllerContext";
const pwRegEx = /^(?=.*?[A-Z])(?=.*?[a-z])(?=.*?[0-9])(?=.*?[#?!@$%^&*{};.,'_-]).{8,}$/;
const emailRegEx = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/

export function SignUp({ username, cancel, callback }) {
  const appController = useAppController();

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);

  const sign_up = ( setMessage, setDisabled) => {
    
    let username = document.getElementById("username").value;
    let password = document.getElementById("password").value;
    let name = document.getElementById("name").value;
    let email = document.getElementById("email").value;
    let zip = document.getElementById("zip").value;
    let token = localStorage.getItem("token");
    setDisabled(true);
    BoMOnlineAPI({ signup: { username, password, token, name, email, zip } }).then(results => {

      setDisabled(false);
      if (!results?.signup?.isSuccess) {
        setMessage(results?.signup?.msg);
      }
      else if (results?.signup?.user) {
        ReactPixel.trackSingle(fbPixel, 'track', 'CompleteRegistration'); 
        analytics.goal(GOALS.SIGNUP);
        appController.functions.processSignIn({ user: results?.signup, callback: callback });
      }
      else {
        setMessage("could_not_sign_up");
      }

    }).catch(e => {
      setDisabled(false);
      setMessage("could_not_sign_up");
    });
  }



  const scrubUsername = (username) => {
    return username.toLowerCase().replace(/[^0-9a-z.-]/ig, '')
  }

  const [validatonMode, setValidationMode] = useState(false);
  const [touched, setTouched] = useState({});
  // show a field's error once the user has left it (blur) or tried to submit - never on hover
  const invalid = (key) => (validatonMode || touched[key]) && !inputs[key];
  const touch = (key) => setTouched(t => (t[key] ? t : { ...t, [key]: true }));
  const fieldProps = (key) => ({
    onBlur: () => touch(key),
    invalid: !!invalid(key),
  });
  const [readyToSubmit, setReady] = useState(false);

  const updateCondition = (key, val) => {
    if (val === undefined) val = true;
    if (val === "") val = false;
    setInputs(state => {
      state[key] = val
      let isReady = Object.values(state).every(x => x !== null && x !== false);
      setReady(isReady);
      return { ...state };
    }
    )
  }

  const handleChange = (key, e) => {
    let val = e.target.value;
    if (key === "username") {
      e.target.value = scrubUsername(val);
      updateCondition("username")
    }
    if (key === "name") updateCondition("name", val);
    if (key === "email") updateCondition("email", emailRegEx.test(val));
    if (key === "pass") {
      updateCondition("pass_val", val);
      updateCondition("pass", pwRegEx.test(val));
    }
    if (key === "pass2") {
      updateCondition("pass_match", inputs.pass_val === val);
    }

  }

  const [inputs, setInputs] = useState({
    username: null,
    pass: null,
    pass_val: null,
    pass_match: null,
    email: null,
    name: null
  })

  const validateForm = () => {
    setValidationMode(true);
  }

  if(username===true) username=null;

  return <>
      <h5>{label("sign_up")}</h5>
      <div className="helpmsg">{label("privacy_policy_review_x", [<Link to="/about/privacy">{label("privacy_policy")}</Link>])}</div>
      <InputGroup className={invalid("username") ? "req" : null}>
          <InputGroupText aria-hidden="true">
            👤
          </InputGroupText>
        <Label for="username" className="visually-hidden">{label("username")}</Label>
        <Input id="username" {...fieldProps("username")} placeholder={label("username")} defaultValue={username} disabled={loading} type="text" onChange={(e) => handleChange("username", e)} />
      </InputGroup>
      <InputGroup className={invalid("name") ? "req" : null}>
          <InputGroupText aria-hidden="true">
            🏷️
          </InputGroupText>
        <Label for="name" className="visually-hidden">{label("name")}</Label>
        <Input id="name" {...fieldProps("name")} placeholder={label("name")} disabled={loading} type="text" onChange={(e) => handleChange("name", e)} />
      </InputGroup>
      <InputGroup className={invalid("email") ? "req" : null}>
          <InputGroupText aria-hidden="true">
            ✉️
          </InputGroupText>
        <Label for="email" className="visually-hidden">{label("email")}</Label>
        <Input id="email" {...fieldProps("email")} placeholder={label("email")} disabled={loading} type="text" onChange={(e) => handleChange("email", e)} />
      </InputGroup>
      <InputGroup>
          <InputGroupText aria-hidden="true">
            📍
          </InputGroupText>
        <Label for="zip" className="visually-hidden">{label("zip_code")} ({labelOr("optional", "optional")})</Label>
        <Input id="zip" placeholder={label("zip_code") + " (" + labelOr("optional", "optional") + ")"} disabled={loading} type="text" onChange={(e) => handleChange("zip", e)} />
      </InputGroup>
      <InputGroup className={invalid("pass") ? "req" : null}>
          <InputGroupText aria-hidden="true">
            🔑
          </InputGroupText>
        <Label for="password" className="visually-hidden">{label("password")}</Label>
        <Input
          id="password"
          {...fieldProps("pass")}
          aria-describedby="signup-pw-rules"
          placeholder={label("password")}
          type="password"
          autoComplete="off" onChange={(e) => handleChange("pass", e)}
        />
      </InputGroup>
      <InputGroup className={invalid("pass_match") ? "req" : null}>
          <InputGroupText aria-hidden="true">
            🔑
          </InputGroupText>
        <Label for="password2" className="visually-hidden">{label("confirm_password")}</Label>
        <Input
          id="password2"
          {...fieldProps("pass_match")}
          placeholder={label("confirm_password")}
          disabled={loading}
          type="password"
          autoComplete="off"
          onChange={(e) => handleChange("pass2", e)}
        />
      </InputGroup>
      <div id="signup-pw-rules" className="helpmsg">{labelOr("pasword_requirements", "Password: 8+ characters with upper and lower case, a number and a symbol.")}</div>
      <Validator inputs={inputs} />
      <div className="helpmsg">{label("tos_agree_x", [<Link to="/about/tos">{label("terms_of_service")}</Link>])} .</div>
      <div className="Login">
        <Button
          disabled={loading}
          className={"login"}
          onClick={() => {
            validateForm();
            if (!readyToSubmit) {
              // surface the problems and move to the first invalid field instead of submitting blind
              const first = ["username", "name", "email", "pass", "pass_match"].find(k => !inputs[k]);
              const id = { username: "username", name: "name", email: "email", pass: "password", pass_match: "password2" }[first];
              document.getElementById(id)?.focus();
              return;
            }
            sign_up(setMessage, setLoading);
          }}
        >
          {label("sign_up")}</Button>
        {cancel ? <Button className={"login"} onClick={cancel} >{label("cancel")}</Button> : null }
      </div>
      {message ? <Alert color="danger" fade={true}>⚠️ {label(message)}</Alert> : null}
    </>
}

function checkPasswords(inputs) {
  if (inputs.pass === false) return "🔑 " + label("pasword_requirements");
  if (inputs.pass_match === false) return "🔑 " + label("password_no_match");
  return null
}


function Validator({ inputs }) {

  let message = checkPasswords(inputs);

  if (!message) return null

  return <Alert color="warning" fade={true}>{message} </Alert>
}