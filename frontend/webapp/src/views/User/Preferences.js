
import { Alert, Button, Card, CardBody, CardHeader, Label } from "reactstrap";
import { isMessengerNavigationEnabled } from '../../models/featureFlags';
import { label } from "src/models/Utils"
import ToggleSwitch from "../_Common/ToggleSwitch";
import { useEffect, useState } from "react";
import BoMOnlineAPI, { assetUrl } from "src/models/BoMOnlineAPI";
import "./Preferences.css"

import audio from "src/views/_Common/svg/audio.svg"
import chat from "src/views/_Common/svg/chat.svg"
import darkmode from "src/views/_Common/svg/darkmode.svg"
import autoplay from "src/views/_Common/svg/autoplay.svg"
import commentary from "src/views/_Common/svg/commentary.svg"
import illustrations from "src/views/_Common/svg/illustrations.svg"
import preferences from "src/views/_Common/svg/preferences.svg"
import sound from "src/views/_Common/svg/sound.svg"
import facsimiles from "src/views/_Common/svg/fax.svg"
import { useAppController } from "src/contexts/AppControllerContext";
import StudyAlertPreferences from "./StudyAlertPreferences";



export default function User() {
  const USE_MESSENGER = isMessengerNavigationEnabled();
    const appController = useAppController();

    useEffect(() => { document.title = label("preferences") + " | " + label("home_title"); }, [])

    const lang = appController.states.preferences.lang;
    const userToken = appController.states.user.token;

    const [publications, setPublications] = useState(null);
    const [loading, setLoading] = useState(false);
    if (!publications && !loading) {
        setLoading(true);
        BoMOnlineAPI({ publications: true }).then(result => {
            setPublications(result.publications.filter(x=>!!x));
        })
    }
    const toggleValue = (value) => {
        let prefs = appController.states.preferences;
        prefs[value] = !prefs[value];
        appController.functions.updatePrefs(prefs);
    }
    const toggleAudio = () => toggleValue("audio");
    const toggleAutoPlay = () => toggleValue("autoplay");
    const toggleSound = () => toggleValue("sound");
    const toggleArt = () => toggleValue("art");

    const toggleCommentary = () => {
        let prefs = appController.states.preferences;
        prefs.commentary.on = !prefs.commentary.on;
        appController.functions.updatePrefs(prefs);
    }
		const toggleControversialCommentary = () => {
			let prefs = appController.states.preferences;
			prefs.controversialCommentary = !prefs.controversialCommentary;
			appController.functions.updatePrefs(prefs);
	}
    const toggleFax = () => {
        let prefs = appController.states.preferences;
        prefs.facsimiles.on = !prefs.facsimiles.on;
        appController.functions.updatePrefs(prefs);
    }
    const toggleChat = () => {
        let prefs = appController.states.preferences;
        prefs.canned_responses = !prefs.canned_responses;
        appController.functions.updatePrefs(prefs);
    }

    const toggleDarkMode = () => {
        let prefs = appController.states.preferences;
        prefs.darkMode = !prefs.darkMode;
        appController.functions.updatePrefs(prefs);
    }

    const toggleCommentarySource = (e, source_id) => {
        e.preventDefault();
        let prefs = appController.states.preferences;
        let sources = prefs.commentary.filter.sources;
        if (sources.includes(source_id)) {
            const index = sources.indexOf(source_id);
            if (index > -1) {
                sources.splice(index, 1);
            }
        }
        else {
            sources.push(source_id);
        }
        prefs.commentary.filter.sources = sources;
        appController.functions.updatePrefs(prefs);
    }

    const toggleFaxVersion = (e, version_slug) => {
        e.preventDefault();
        let prefs = appController.states.preferences;
        let versions = prefs.facsimiles.filter.versions;
        if (versions.includes(version_slug)) {
            const index = versions.indexOf(version_slug);
            if (index > -1) {
                versions.splice(index, 1);
            }
        }
        else {
            versions.push(version_slug);
        }
        prefs.facsimiles.filter.versions = versions;
        appController.functions.updatePrefs(prefs);
    }


    let pubs = publications?.map((publication,i) => <Label key={i} rating={publication?.source_rating} onClick={(e) => toggleCommentarySource(e, parseInt(publication?.source_id))}><Card className={"publicationCard"} >
        <CardHeader>
            <input
                type="checkbox"
                readOnly
                checked={!appController.states.preferences.commentary.filter.sources.includes(parseInt(publication?.source_id))}
            />
            <div>
            <div className="source_title">{publication?.source_title}</div>
            <div className="source_name">{publication?.source_name}</div>
            <div className="source_publisher">© {publication?.source_year || 2000}, {publication?.source_publisher}</div>
            </div>
        </CardHeader>

        <CardBody className={"publicationCardBody"}>
            <img src={`${assetUrl}/source/cover/${publication?.source_id.padStart(3, '0')}`} />

            <div>{publication?.source_description}</div>
        </CardBody>
    </Card></Label>)

    let faxs = Object.values((appController?.preLoad?.fax || [])).map((fax,i) => <Label key={i} onClick={(e) => toggleFaxVersion(e, fax.slug)}><Card className={"faxCard"} >
        <CardHeader className={"faxCardHead"}>
            <input
                type="checkbox"
                readOnly
                checked={!appController.states.preferences.facsimiles.filter.versions.includes(fax.slug)}
            />
            <b>{fax.title}</b>
        </CardHeader>

        <CardBody className={"faxCardBody"}>

            <img src={`${assetUrl}/fax/covers/${fax.slug}`} />
            <div>
                <i>{fax.info}</i>
            </div>
        </CardBody>
    </Card></Label>);

    const [clearLabel, setClearLabel] = useState(label("clear_cache"));

    const clearCache = () => {//delete indexedDB BoMCache > items
        setClearLabel(label("clearing_cache"));
        let request = window.indexedDB.deleteDatabase("BoMCache");
        request.onsuccess = function () {
            window.location = "/study";
        };
        request.onerror = function () {
            alert("Error deleting database.");
        };
        

    }

    return <>
        <Card className={"userPrefs"}>
            <CardHeader className="prefHeader">
                <h5 className="title"><img src={preferences} />{label("preferences")}</h5>
                <Button  onClick={clearCache}
                >{label(clearLabel)}</Button>
                </CardHeader>
            <CardBody>
                <h5 className="title">
                    <Label className="audio_narration"><img src={audio} />
                        {label("audio_narration")}
                        <ToggleSwitch
                            id="audioSwitch"
                            onText={label("on")}
                            offText={label("off")}
                            onChange={toggleAudio}
                            value={appController.states.preferences.audio}
                            onColor="default"
                            offColor="default"
                        />
                    </Label>
                </h5>
                <hr />
                <h5 className="title">
                    <Label className="auto_play"><img src={autoplay} />
                        {label("auto_play")}
                        <ToggleSwitch
                            id="audioSwitch"
                            onText={label("on")}
                            offText={label("off")}
                            onChange={toggleAutoPlay}
                            value={appController.states.preferences.autoplay}
                            onColor="default"
                            offColor="default"
                        />
                    </Label>
                </h5>
                <hr />
                {USE_MESSENGER && <>
                <h5 className="title">
                    <Label className="canned_responses"><img src={chat} />
                        {label("message_hints")}
                        <ToggleSwitch
                            onText={label("on")}
                            offText={label("off")}
                            onChange={toggleChat}
                            value={appController.states.preferences.canned_responses}
                            onColor="default"
                            offColor="default"
                        />
                    </Label>
                </h5>
                <hr />
                </>}
                {USE_MESSENGER && userToken && <EmailNotificationPreferences token={userToken} />}
                {USE_MESSENGER && userToken && <StudyAlertPreferences token={userToken} />}
                <h5 className="title">
                    <Label className="dark_mode"><img src={darkmode} />
                        {label("dark_mode")}
                        <ToggleSwitch
                            onText={label("on")}
                            offText={label("off")}
                            onChange={toggleDarkMode}
                            value={appController.states.preferences.darkMode}
                            onColor="default"
                            offColor="default"
                        />
                    </Label>
                </h5>
                <hr />
                <h5 className="title">
                    <Label className="sound_effects"><img src={sound} />
                        {label("sound_effects")}
                        <ToggleSwitch
                            onText={label("on")}
                            offText={label("off")}
                            onChange={toggleSound}
                            value={appController.states.preferences.sound}
                            onColor="default"
                            offColor="default"
                        />
                    </Label>
                </h5>

                <hr />
                <h5 className="title">
                    <Label className="illustrations"><img src={illustrations} />
                        {label("art")}
                        <ToggleSwitch
                            onText={label("on")}
                            offText={label("off")}
                            onChange={toggleArt}
                            value={appController.states.preferences.art}
                            onColor="default"
                            offColor="default"
                        />
                    </Label>
                </h5>


                <Publications pubs={pubs} toggleCommentary={toggleCommentary} toggleControversialCommentary={toggleControversialCommentary}/>

                {(!lang || lang==="en") && <><hr/><h5 className="title">
                    <Label className="fax_select"><img src={facsimiles} />
                        {label("facsimiles")}
                        <ToggleSwitch
                            onText={label("on")}
                            offText={label("off")}
                            onChange={toggleFax}
                            value={appController.states.preferences.facsimiles.on}
                            onColor="default"
                            offColor="default"
                        />
                    </Label>
                </h5>

                <div className={"faxCards"}>
                    {(appController.states.preferences.facsimiles.on ? faxs ? faxs : <div>{label("loading_facsimiles")}</div> : null)}
                </div></>}

            </CardBody>
        </Card></>

}

const EMAIL_CATEGORIES = ["reply", "mention", "direct_message", "invite"];

function EmailNotificationPreferences({ token }) {
    const [values, setValues] = useState(null);
    const [error, setError] = useState(false);

    useEffect(() => {
        let mounted = true;
        BoMOnlineAPI({ emailPreferences: true }, { useCache: false, authToken: token })
            .then(result => {
                if (!mounted) return;
                const rows = Array.isArray(result.emailPreferences) ? result.emailPreferences : [];
                setValues(Object.fromEntries(EMAIL_CATEGORIES.map(category => [
                    category,
                    !!rows.find(row => row.category === category)?.enabled,
                ])));
            })
            .catch(() => mounted && setError(true));
        return () => { mounted = false; };
    }, [token]);

    const toggle = async category => {
        const enabled = !values[category];
        setValues(current => ({ ...current, [category]: enabled }));
        setError(false);
        try {
            await BoMOnlineAPI(
                { updateEmailPreference: { category, enabled } },
                { useCache: false, authToken: token },
            );
        } catch (_error) {
            setValues(current => ({ ...current, [category]: !enabled }));
            setError(true);
        }
    };

    if (!values) return null;
    return <>
        <hr />
        <h5 className="title"><img src={chat} />{label("email_notifications")}</h5>
        <p>{label("email_notifications_description")}</p>
        {error && <Alert color="warning">{label("error")}</Alert>}
        {EMAIL_CATEGORIES.map(category => <h5 className="title" key={category}>
            <Label className={`email_notification_${category}`}>
                {label(`email_notification_${category}`)}
                <ToggleSwitch
                    onText={label("on")}
                    offText={label("off")}
                    onChange={() => toggle(category)}
                    value={values[category]}
                    onColor="default"
                    offColor="default"
                />
            </Label>
        </h5>)}
    </>;
}


function Publications({pubs,toggleControversialCommentary,toggleCommentary}){
    const appController = useAppController();

    if(!pubs) return false;

    let gpubs = pubs.filter(p=>p.props.rating!=="R");
    let rpubs = pubs.filter(p=>p.props.rating==="R");


    let controversial = (rpubs && rpubs.length > 0) ? <>
    <Alert color="warning">{label("controversial_commentaries_warning")}</Alert>
    <div className={"publicationCards"}>{rpubs}</div></> : null;

    if(!gpubs.length && !rpubs.length) return false;


    const isOn = !!appController.states.preferences.commentary.on

		const showControversial = appController.states.preferences.controversialCommentary

    return   <>
    
    <hr />
    <h5 className="title">
                    <Label className="commentary_select"><img src={commentary} />
                        {label("commentary_singular")}
                        <ToggleSwitch
                            onText={label("on")}
                            offText={label("off")}
                            onChange={toggleCommentary}
                            value={appController.states.preferences.commentary.on}
                            onColor="default"
                            offColor="default"
                        />
                    </Label>
                </h5>
    
                {isOn && <><div className={"publicationCards"}>{gpubs}</div>
                    {rpubs.length && <h5 className="title">
                    <Label className="fax_select"><img src={commentary} />
                        {label("controversial_commentaries")}
                        <ToggleSwitch
                            onText={label("Hide")}
                            offText={label("Show")}
                            onChange={toggleControversialCommentary}
                            value={showControversial}
                            onColor="default"
                            offColor="default"
                        />
                    </Label>
                </h5>}
                {showControversial ? controversial : <></> }
                </>}

    </>


}
