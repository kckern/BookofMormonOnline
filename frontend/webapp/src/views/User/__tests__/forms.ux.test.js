import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import { vi } from "vitest";
import { deferred, makeAppController, withAppController } from "src/test-utils/ux";

vi.mock("src/models/BoMOnlineAPI", () => ({ default: vi.fn(), assetUrl: "https://media.example", fbPixel: "x" }));
vi.mock("../SocialSignIn", () => ({ default: () => null }));
vi.mock("../AccountRecovery", () => ({ default: () => null }));
vi.mock("react-facebook-pixel", () => ({ default: { trackSingle: vi.fn() } }));
vi.mock("src/models/analytics/index.js", () => ({ analytics: { goal: vi.fn() }, GOALS: {} }));
import BoMOnlineAPI from "src/models/BoMOnlineAPI";
import SignIn from "../SignIn";
import { SignUp } from "../SignUp";
import ToggleSwitch from "../../_Common/ToggleSwitch";
import Contact from "../../Contact/Contact";

const dict = {
  username: "Username", password: "Password", login: "Log in", logging_in: "Logging in", // pragma: allowlist secret (UI label text, not a credential)
  could_not_login: "Could not log in", bad_credentials: "Wrong username or password",
  signup: "Sign up", sign_up: "Sign up", name: "Name", email: "Email",
  dark_mode: "Dark mode", on: "On", off: "Off", contact: "Contact",
};

const mountSignIn = (appController = makeAppController()) =>
  render(<MemoryRouter>{withAppController(<SignIn />, appController)}</MemoryRouter>);

const fill = (user = "kc", pass = "pw") => {
  fireEvent.change(document.getElementById("username"), { target: { value: user } });
  fireEvent.change(document.getElementById("password"), { target: { value: pass } });
};

beforeEach(() => {
  global.dictionary = dict;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("SignIn form", () => {
  // KNOWN DEFECT: views/User/SignIn.js:64-79 controls carry only a placeholder (and an emoji
  // InputGroupText); no <label>/aria-label, so screen readers get no accessible name once typing starts.
  it.fails("username and password controls have programmatic labels", () => {
    mountSignIn();
    expect(screen.getByLabelText(/username/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/password/i)).toBeInTheDocument();
  });

  it("the password field masks input and Enter submits", () => {
    BoMOnlineAPI.mockReturnValue(deferred().promise);
    mountSignIn();
    expect(document.getElementById("password")).toHaveAttribute("type", "password");
    fill();
    fireEvent.keyUp(document.getElementById("password"), { key: "Enter" });
    expect(BoMOnlineAPI).toHaveBeenCalledWith({ signin: expect.objectContaining({ username: "kc", password: "pw" }) });
  });

  it("while pending the controls are disabled and the button says it is working", () => {
    BoMOnlineAPI.mockReturnValue(deferred().promise);
    mountSignIn();
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect(document.getElementById("username")).toBeDisabled();
    expect(document.getElementById("password")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Logging in" })).toBeInTheDocument();
  });

  // KNOWN DEFECT: SignIn.js:67-76 the submit Button is never `disabled` while pending (only the
  // inputs are), so a second click (or Enter via the button) re-submits the credentials.
  it.fails("the submit button is disabled while the request is pending", () => {
    BoMOnlineAPI.mockReturnValue(deferred().promise);
    mountSignIn();
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect(screen.getByRole("button", { name: "Logging in" })).toBeDisabled();
  });

  it("a rejected sign-in shows the error in an announced alert", async () => {
    BoMOnlineAPI.mockRejectedValue(new Error("down"));
    mountSignIn();
    fill();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Log in" })));
    expect(screen.getByRole("alert")).toHaveTextContent("Could not log in");
  });

  it("server-side rejection message is announced (role=alert)", async () => {
    BoMOnlineAPI.mockResolvedValue({ signin: { isSuccess: false, msg: "bad_credentials" } });
    mountSignIn();
    fill();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Log in" })));
    expect(screen.getByRole("alert")).toHaveTextContent("Wrong username or password");
  });

  // KNOWN DEFECT: SignIn.js:47-49 the .catch sets the message but never calls setBtnLoading(false),
  // so after a network failure the inputs stay disabled and the user cannot retry without a reload.
  it.fails("after a network failure the form is usable again", async () => {
    BoMOnlineAPI.mockRejectedValue(new Error("down"));
    mountSignIn();
    fill();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Log in" })));
    expect(document.getElementById("username")).not.toBeDisabled();
  });

  // KNOWN DEFECT: SignIn.js:82 the error Alert is not tied to the field (no aria-describedby /
  // aria-invalid on #password), so the error is not exposed as the field's description.
  it.fails("the error message is linked to the password field via aria-describedby", async () => {
    BoMOnlineAPI.mockResolvedValue({ signin: { isSuccess: false, msg: "bad_credentials" } });
    mountSignIn();
    fill();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Log in" })));
    const alert = screen.getByRole("alert");
    expect(alert.id).toBeTruthy();
    expect(document.getElementById("password").getAttribute("aria-describedby")).toContain(alert.id);
  });
});

describe("SignUp form", () => {
  const mountSignUp = () =>
    render(<MemoryRouter>{withAppController(<SignUp cancel={() => {}} />)}</MemoryRouter>);

  // KNOWN DEFECT: views/User/SignUp.js:105-148 every control (username, name, email, zip, two
  // passwords) is placeholder-only: no <label> or aria-label.
  it.fails("every sign-up control has a programmatic label", () => {
    mountSignUp();
    for (const id of ["username", "name", "email", "zip", "password"]) {
      const el = document.getElementById(id);
      const named = el.getAttribute("aria-label") || el.labels?.length || el.getAttribute("aria-labelledby");
      expect(named, id).toBeTruthy();
    }
  });

  it("a weak password produces an announced warning", () => {
    mountSignUp();
    fireEvent.change(document.getElementById("password"), { target: { value: "weak" } });
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});

describe("ToggleSwitch (dark-mode / preferences toggles)", () => {
  it("is a switch with checked state, named by its wrapping label, toggling once per click", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <label>
        Dark mode
        <ToggleSwitch value={false} onChange={onChange} onText="On" offText="Off" />
      </label>,
    );
    const sw = screen.getByRole("switch", { name: /dark mode/i });
    expect(sw).not.toBeChecked();
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledTimes(1);
    rerender(
      <label>
        Dark mode
        <ToggleSwitch value={true} onChange={onChange} onText="On" offText="Off" />
      </label>,
    );
    expect(screen.getByRole("switch", { name: /dark mode/i })).toBeChecked();
  });

  it("a disabled switch cannot be toggled", () => {
    const onChange = vi.fn();
    render(<label>X<ToggleSwitch value={false} onChange={onChange} disabled /></label>);
    userEvent.click(screen.getByRole("switch"));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("Contact page", () => {
  // KNOWN DEFECT: views/Contact/Contact.js:30-32 the "contact_form" card has an empty <CardBody>:
  // the heading promises a form but there are no fields or submit button.
  it.fails("the contact-form card contains a labelled form", () => {
    render(<MemoryRouter><Contact /></MemoryRouter>);
    expect(screen.getByRole("textbox", { name: /message|email|name/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /send|submit/i })).toBeInTheDocument();
  });

  it("social links open in a new tab with rel=noreferrer", () => {
    render(<MemoryRouter><Contact /></MemoryRouter>);
    for (const a of screen.getAllByRole("link")) {
      expect(a).toHaveAttribute("target", "_blank");
      expect(a.getAttribute("rel")).toMatch(/noreferrer|noopener/);
    }
  });
});
