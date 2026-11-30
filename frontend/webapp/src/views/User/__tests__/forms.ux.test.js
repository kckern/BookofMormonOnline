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
  it("username and password controls have programmatic labels", () => {
    mountSignIn();
    expect(screen.getByLabelText(/username/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/password/i)).toBeInTheDocument();
  });

  it("Enter in the USERNAME field submits too", () => {
    BoMOnlineAPI.mockReturnValue(deferred().promise);
    mountSignIn();
    fill();
    fireEvent.keyUp(document.getElementById("username"), { key: "Enter" });
    expect(BoMOnlineAPI).toHaveBeenCalledTimes(1);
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

  it("the submit button is disabled while the request is pending", () => {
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

  it("after a network failure the form is usable again", async () => {
    BoMOnlineAPI.mockRejectedValue(new Error("down"));
    mountSignIn();
    fill();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Log in" })));
    expect(document.getElementById("username")).not.toBeDisabled();
  });

  it("the error message is linked to the password field via aria-describedby", async () => {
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

  it("every sign-up control has a programmatic label", () => {
    mountSignUp();
    for (const id of ["username", "name", "email", "zip", "password", "password2"]) {
      const el = document.getElementById(id);
      const named = el.getAttribute("aria-label") || el.labels?.length || el.getAttribute("aria-labelledby");
      expect(named, id).toBeTruthy();
    }
  });

  it("an invalid email is flagged when the user leaves the field (blur), not on hover", () => {
    mountSignUp();
    const email = document.getElementById("email");
    fireEvent.change(email, { target: { value: "nope" } });
    expect(email).not.toHaveAttribute("aria-invalid", "true");
    fireEvent.blur(email);
    expect(email).toHaveAttribute("aria-invalid", "true");
  });

  it("hovering the submit button does not arm validation or disable it", () => {
    mountSignUp();
    const btn = screen.getAllByRole("button", { name: /sign up/i })[0];
    fireEvent.mouseEnter(btn);
    expect(btn).not.toBeDisabled();
    expect(document.getElementById("email")).not.toHaveAttribute("aria-invalid", "true");
  });

  it("submitting an incomplete form (keyboard/touch) does not call the API and focuses the first invalid field", () => {
    BoMOnlineAPI.mockClear();
    mountSignUp();
    fireEvent.click(screen.getAllByRole("button", { name: /sign up/i })[0]);
    expect(BoMOnlineAPI).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.getElementById("username"));
    expect(document.getElementById("username")).toHaveAttribute("aria-invalid", "true");
  });

  it("the password rules are visible up front and tied to the password field", () => {
    mountSignUp();
    const rules = document.getElementById("signup-pw-rules");
    expect(rules).toBeInTheDocument();
    expect(document.getElementById("password").getAttribute("aria-describedby")).toContain("signup-pw-rules");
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
  const contactMd =
    "## Contact\r\nGet in touch:\r\n* **Email**\\\r\n[team@example.org](mailto:team@example.org)\r\n" +
    "* **Twitter**\\\r\n[@x](https://twitter.com/x)";

  it("shows the contact email from the CMS contact markdown, and no empty form card", async () => {
    BoMOnlineAPI.mockResolvedValue({ markdown: { contact: { slug: "contact", markdown: contactMd } } });
    render(<MemoryRouter><Contact /></MemoryRouter>);
    const mail = await screen.findByRole("link", { name: "team@example.org" });
    expect(mail).toHaveAttribute("href", "mailto:team@example.org");
    expect(BoMOnlineAPI).toHaveBeenCalledWith({ markdown: ["contact"] });
    for (const body of document.querySelectorAll(".card-body")) {
      expect(body.textContent.trim(), "no card is left empty").not.toBe("");
    }
  });

  it("if the contact markdown is unavailable, no empty card is rendered", async () => {
    BoMOnlineAPI.mockRejectedValue(new Error("down"));
    render(<MemoryRouter><Contact /></MemoryRouter>);
    await act(async () => {});
    expect(screen.queryByRole("link", { name: /@/ })).toBeNull();
    for (const body of document.querySelectorAll(".card-body")) {
      expect(body.textContent.trim()).not.toBe("");
    }
  });

  it("social links open in a new tab with rel=noreferrer", async () => {
    BoMOnlineAPI.mockResolvedValue({ markdown: { contact: { markdown: contactMd } } });
    render(<MemoryRouter><Contact /></MemoryRouter>);
    await screen.findByRole("link", { name: "team@example.org" });
    for (const a of screen.getAllByRole("link").filter((a) => a.getAttribute("href").startsWith("http"))) {
      expect(a).toHaveAttribute("target", "_blank");
      expect(a.getAttribute("rel")).toMatch(/noreferrer|noopener/);
    }
  });
});
