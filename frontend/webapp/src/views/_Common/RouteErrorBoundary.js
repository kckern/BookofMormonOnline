import React from "react";
import { useLocation } from "react-router-dom";
import labelOr from "src/views/Home/tiles/_ds/labelOr";

/**
 * Route-level error boundary. A render error in a view (or a rejected lazy() import) used to unmount
 * the whole app to a blank page; now the shell (header/sidebar) stays usable and the routed area shows
 * a recoverable message. The boundary resets itself when the route changes, so navigating away works.
 */
class Boundary extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error("route crashed:", error);
  }

  componentDidUpdate(prev) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="container text-center" style={{ display: "block", margin: "3em auto" }}>
        <h2 className="title lg-4">{labelOr("route_error_title", "Something went wrong on this page.")}</h2>
        <p>{labelOr("route_error_body", "You can reload, or use the menu to go somewhere else.")}</p>
        <button type="button" onClick={() => window.location.reload()}>{labelOr("reload", "Reload")}</button>
      </div>
    );
  }
}

export default function RouteErrorBoundary({ children }) {
  const { pathname } = useLocation();
  return <Boundary resetKey={pathname}>{children}</Boundary>;
}
