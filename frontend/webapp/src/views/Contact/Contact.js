

import "./Contact.css";

import { Card, CardHeader, CardBody, Button } from "reactstrap";
import Masonry from "react-masonry-css";
import facebook from "./img/facebook.png";
import twitter from "./img/twitter.png";
import instagram from "./img/instagram.png";
import patreon from "./img/patreon.png";
import { label } from "src/models/Utils";
import BoMOnlineAPI from "src/models/BoMOnlineAPI";
import { useEffect, useState } from "react";

/**
 * The contact address lives in the About page's "contact" markdown (CMS
 * content, the same source /about renders). Pull the first mailto: link out
 * of it so the address is never hard-coded here.
 */
export function contactEmailFromMarkdown(markdown) {
  const m = /mailto:([^)\s"'>]+)/i.exec(markdown || "");
  return m ? m[1] : null;
}

function Contact() {
  const breakpointColumnsObj = {
    default: 2,
    1200: 1,
  };
  const [email, setEmail] = useState(null);
  useEffect(() => {
    let live = true;
    Promise.resolve(BoMOnlineAPI({ markdown: ["contact"] }))
      .then((result) => {
        if (live) setEmail(contactEmailFromMarkdown(result?.markdown?.contact?.markdown));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return (
    <div className="container">
      <div id="page">
        <h3 className="title lg-4 text-center">{label("contact")}</h3>
        <div className="contact">
          <Masonry
            breakpointCols={breakpointColumnsObj}
            className="my-masonry-grid"
            columnClassName="my-masonry-grid_column"
          >
            {email && (
              <Card className="contact-email">
                <CardHeader className="text-center">
                  <h5>{label("email")}</h5>
                </CardHeader>
                <CardBody>
                  <a className="btn btn-secondary" href={`mailto:${email}`}>
                    {email}
                  </a>
                </CardBody>
              </Card>
            )}
            <Card>
              <CardHeader className="text-center">
                <h5>{label("social_media")}</h5>
              </CardHeader>
              <CardBody>
                <a
                  target={"_blank"}
                  href="https://www.facebook.com/BookofMormonOnline"
                  rel="noreferrer"
                >
                  <Button>
                    {" "}
                    <img src={facebook} /> {label("facebook")}
                  </Button>
                </a>
                <a
                  target={"_blank"}
                  href="https://www.twitter.com/BkMormonOnline"
                  rel="noreferrer"
                >
                  <Button>
                    {" "}
                    <img src={twitter} /> {label("twitter")}
                  </Button>
                </a>
                <a
                  target={"_blank"}
                  href="https://www.instagram.com/BookofMormonOnline"
                  rel="noreferrer"
                >
                  <Button>
                    {" "}
                    <img src={instagram} /> {label("instagram")}
                  </Button>
                </a>
                <a
                  target={"_blank"}
                  href="https://www.patreon.com/bookofmormononline"
                  rel="noreferrer"
                >
                  <Button>
                    {" "}
                    <img src={patreon} /> {label("patreon")}
                  </Button>
                </a>
              </CardBody>
            </Card>
          </Masonry>
        </div>
      </div>
    </div>
  );
}

export default Contact;
