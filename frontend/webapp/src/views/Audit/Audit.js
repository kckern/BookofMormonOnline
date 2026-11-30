import { useCallback, useEffect, useState, useRef } from "react";
import Loader from "../_Common/Loader";
import { useNavigate, useLocation } from "react-router-dom";
import { useLegacyParams } from "src/models/routeParams";
import "./Audit.css";
import axios from "axios";

import en from "../_Common/svg/flags/en.svg"
import vn from "../_Common/svg/flags/vn.svg"
import ko from "../_Common/svg/flags/kr.svg"
import swe from "../_Common/svg/flags/swe.svg"
import fr from "../_Common/svg/flags/fr.svg"
import de from "../_Common/svg/flags/de.svg"
import ru from "../_Common/svg/flags/ru.svg"
import es from "../_Common/svg/flags/es.svg"
import tgl from "../_Common/svg/flags/tgl.svg"
import tr from "../_Common/svg/flags/tr.svg"



import { Button, Card, CardBody, CardHeader, Nav, NavItem } from "reactstrap";
import { determineLanguage } from "../../models/Utils";
import { ApiBaseUrl, assetUrl } from "../../models/BoMOnlineAPI";
import SignIn from "../User/SignIn";
import { useAppController } from "src/contexts/AppControllerContext";

//"bom_map name gpt-4" "bom_map desc gpt-4" "bom_division description gpt-4" "bom_page title gpt-4" "bom_section title  gpt-4" "bom_connection text  gpt-4" "bom_capsulation description  gpt-4" "bom_label label_text" "bom_people title" "bom_places info" "bom_text heading" "bom_markdown markdown gpt-4"
const bom_types = [
    {
        label: "UI Labels",
        slug: "labels",
        table: "bom_label",
        refkey: "label_text",
    },
    {
        label: "Page titles",
        slug: "page-titles",
        table: "bom_page",
        refkey: "title",
    },
    {
        label: "Section titles",
        slug: "section-titles",
        table: "bom_section",
        refkey: "title",
    },
    {
        label: "Subheadings",
        slug: "subheadings",
        table: "bom_text",
        refkey: "heading",
    },
    {
        label: "Divisions",
        slug: "divisions",
        table: "bom_division",
        refkey: "description",
    },
    {
        label: "People Names",
        slug: "people-names",
        table: "bom_people",
        refkey: "name",
    },
    {
        label: "People Titles",
        slug: "people-titles",
        table: "bom_people",
        refkey: "title",
    },
    {
        label: "Synopses",
        slug: "synopses",
        table: "bom_narration",
        refkey: "description",
    },
    {
        label: "Connections",
        slug: "connections",
        table: "bom_connection",
        refkey: "text",
    },
    {
        label: "Capsulations",
        slug: "capsulations",
        table: "bom_capsulation",
        refkey: "description",
    },
    /*
    {
        label: "Map Titles",
        slug: "map-titles",
        table: "bom_map",
        refkey: "name",
    },
    {
        label: "Map Descriptions",
        slug: "map-descriptions",
        table: "bom_map",
        refkey: "desc",
    }
    {
        label: "Place Names",
        slug: "place-names",
        table: "bom_places",
        refkey: "name",
    },
    {
        label: "Place Descriptions",
        slug: "place-descriptions",
        table: "bom_places",
        refkey: "info",
    },
    {
        label: "Markdown",
        slug: "markdown",
        table: "bom_markdown",
        refkey: "markdown",
    }
    */
]



// POST /translate on the greenfield backend identifies the caller from the Bearer token (the body
// `user` is ignored). Audit() refreshes this on render; the helpers below read it.
let translateToken = null;
const translateApi = (body) =>
    axios.post(`${ApiBaseUrl}/translate`, body, {
        headers: translateToken ? { Authorization: `Bearer ${translateToken}` } : {},
    });

// { "bom_people:name": {needsRevision, total, unaudited}, ... } from the backend's `counts` action
export const countsByKey = (list) =>
    (Array.isArray(list) ? list : []).reduce((acc, c) => ({ ...acc, [`${c.table}:${c.refkey}`]: c }), {});

// Count pill next to a type label: how many items reviewers flagged Needs Revision. Hidden at 0.
export function RevisionBadge({ counts, type }) {
    const c = counts?.[`${type.table}:${type.refkey}`];
    if (!c || !c.needsRevision) return null;
    return <span className="audit-count" title={`${c.needsRevision} flagged of ${c.total} (${c.unaudited} not yet reviewed)`}
        aria-label={`${c.needsRevision} need revision`}>{c.needsRevision}</span>;
}

async function loadItems(table,refkey,user) {
    const lang = determineLanguage();
   
    const list = await translateApi({
        action: "list",
        table,
        refkey,
        lang,
        user
    });
    return list.data.sort(() => Math.random() - 0.5);
}


export default function  Audit()
{
    const appController = useAppController();

    const {user, token} = appController.states.user;
    translateToken = token || null;
    const navigate = useNavigate();
    const match = { params: useLegacyParams(), url: useLocation().pathname };
    const {key} = match?.params;
    let slugIndex = bom_types.findIndex(i=>i.slug === key);
    if(slugIndex === -1) slugIndex = 0;
    const [index, setIndex] = useState(slugIndex);
    const [items, setItems] = useState([]);
    const [table, setTable] = useState(bom_types[index].table);
    const [refkey, setRefkey] = useState(bom_types[index].refkey);
    const [editMode, setEditMode] = useState(false);
    const [counts, setCounts] = useState({});
    const refreshCounts = useCallback(() => {
        if(!user) return;
        translateApi({action: "counts", lang: determineLanguage()})
            .then(r => setCounts(countsByKey(r.data)))
            .catch(() => {});
    }, [user]);
    useEffect(() => { refreshCounts(); }, [refreshCounts]);

    const BomType = ({ type }) => {
        const isActive = type.table === table && type.refkey === refkey;
        const handleClick = () => {
            setTable(type.table);
            setRefkey(type.refkey);
            loadItems(type.table, type.refkey, user).then(setItems);
            //set history to slug
            navigate(`/audit/${type.slug}`);
        };
    
        return (
            <NavItem key={type.slug} className={isActive ? "active" : ""} onClick={handleClick}>
                {type.label}<RevisionBadge counts={counts} type={type} />
            </NavItem>
        );
    };


    useEffect(() => {
        if(!user) return;
        loadItems(
            table,
            refkey,
            user
        ).then((items) => {
            setItems(items);
        })
    }, [table+refkey, user]);



    if(!user) return <div className="container">
            
      <Card className="card-login">
        <CardBody>
            <SignIn />
        </CardBody>
        </Card>
        </div>
    
    
    return <div className="container" style={{ display: 'block', textAlign: 'center' }}>
        <h2>Translation Review</h2>
        <p>Review the item below and mark it as "Good" or "Needs Revision". If unsure, you can skip it for now.</p>
        <Nav pills className="bomtypes">{bom_types.map(i=>{
            return <BomType type={i} />
        })}</Nav>
        {items.length === 0 ? <Loader /> :
         <AuditItem  onAudited={refreshCounts} setItems={setItems} items={items}  setRefkey={setRefkey} setTable={setTable} typeIndex={index} setTypeIndex={setIndex} user={user}
            setEditMode={setEditMode} editMode={editMode} table={table} refkey={refkey}

         />}
    </div>
}
async function saveItemAudit({id, score, user}) {
    await new Promise(resolve => setTimeout(resolve, 500));

    if(score === null) return;
    const postRequest = translateApi({
        action: "audit",
        id,
        score,
        user
    });

    return await postRequest;
}



export const updatePlaceCoords = async ({lat,lng,map,slug,token}) => {

    var options = {
      method: 'POST',
      url: `${ApiBaseUrl}/coords`,
      headers: {'Content-Type': 'application/json', token},
      data: {lat,lng,map,slug}
    };
    
    const response = await axios.request(options);
    const success = !!response.data.success;
    return success;


}

async function saveItemEdit({id, dst, user}) {
    await new Promise(resolve => setTimeout(resolve, 500));
    const postRequest = translateApi({
        action: "update",
        id,
        value: dst,
        user
    });
    return await postRequest;
}


function AuditItem({onAudited, items,setItems, setTable, setRefkey, typeIndex, setTypeIndex, user, setEditMode, editMode, table, refkey})
{
    const [highlight, setHighlight] = useState(false);
    const [saving, setSaving] = useState(false);
    const index = items.findIndex(item => !item.done);
    const item = items[index];
    const auditItem = useCallback(async (status) => {
        const {id} = item;
        let score = status === "pass" ? 1 : 0;
        if(status === "skip") score = null;
        setSaving(true);
        setHighlight(status);
        await saveItemAudit({id, score, user}); //This takes no time, why no delay?
        if(onAudited) onAudited();
        items[index].done = true;
        setItems([...items]);
        setSaving(false);
        setHighlight(false);
    }, [item, index, items, setItems, onAudited]); // add other dependencies if needed
    
    const updateTableAndRefKey = (num) => {
        num = num > 0 ? 1 : -1; 
        const maxIndex = bom_types.length;
        const newIndex = (typeIndex + num + maxIndex) % maxIndex;
        const newItem = bom_types[newIndex];
        const newTable = newItem.table;
        const newRefkey = newItem.refkey;
        setTable(newTable);
        setRefkey(newRefkey);
        setTypeIndex(newIndex);
        loadItems(newTable, newRefkey, user).then(setItems);
    }

    useEffect(() => {
        const handleKeyDown = (event) => {
            //check if #savebutton exists in dom
            const editMode = !!document.querySelector("#savebutton");
            if(editMode){
                if(event.key === "Escape") setEditMode(false);
                if(event.key === "Enter") document.querySelector("#savebutton").click();
                return;
            }

            switch(event.key) {
                case ' ':
                    if(editMode) return;
                    auditItem("fail");
                    break;
                case 'Enter':
                    if(editMode){
                        const isShift = event.shiftKey;
                        if(isShift) return;
                        event.preventDefault(); // Prevent the default action
                        document.querySelector("#savebutton").click();
                        return;
                    }
                    auditItem("pass");
                    break;
                case 'Escape':
                    if(editMode) return setEditMode(false);
                    auditItem("skip");
                    break;
                case 'ArrowRight':
                    if(editMode) return;
                    event.preventDefault(); // Prevent the default action
                    updateTableAndRefKey(1); // Call the function that updates the table and refkey
                    break;
                case 'ArrowLeft':
                    if(editMode) return;
                    event.preventDefault(); // Prevent the default action
                    updateTableAndRefKey(-1); // Call the function that updates the table and refkey
                    break;
                case 'Tab':
                    if(editMode) return;
                    event.preventDefault(); // Prevent the default action
                    setEditMode(true);
                    // EDIT
                    break;
                default:
                    break;
            }
        };
    
        window.addEventListener('keydown', handleKeyDown);
    
        // Cleanup function to remove the event listener
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [auditItem]);

    useEffect(() => {
        if(!editMode) return;
        //focus on the textarea
        const textarea = document.querySelector("textarea#editor");
        if(textarea) textarea.focus();
    }, [editMode]);

const pickFlag = () => {
    const lang = determineLanguage();
    switch(lang) {
        case "en": return en;
        case "vn": return vn;
        case "ko": return ko;
        case "swe": return swe;
        case "fr": return fr;
        case "de": return de;
        case "ru": return ru;
        case "es": return es;
        case "tgl": return tgl;
        case "tr": return tr;
        default: return en;
    }}

    const {src, dst} = itemRules(item);
    return <><Card className={`audit-item ${saving ? "saving" : ""} ${editMode ? "editMode" : ""}`}>
    <CardHeader className="audit-controls">

    <Button color="info"  onClick={() => auditItem("skip")} className={highlight === "skip" ? "highlight" : ""}>
    ⎋{"\u2003"} Skip For Now
            <span className="keyboardLabel">⎋ Esc</span>
        </Button>

<Button color="danger"  onClick={() => auditItem("fail")} className={highlight === "fail" ? "highlight" : ""}>
    ❌ {"\u2003"} Needs Revision
    <span className="keyboardLabel">⌴ Space</span> 
</Button>

    <Button color="warning"  onClick={() => setEditMode(true)} className={highlight === "edit" ? "highlight" : ""}>
    ✏️ {"\u2003"}  Edit 
        <span className="keyboardLabel">↦ Tab</span> 
    </Button>

        <Button color="success" onClick={() => auditItem("pass")} className={highlight === "pass" ? "highlight" : ""}>
            ✅ {"\u2003"} GOOD
            <span className="keyboardLabel">↩ Return</span>
        </Button>
    </CardHeader>
    <CardBody>
        <div className="audit-dst">
            <div><img src={pickFlag()} alt="Language" /></div>
            <div className="dst-content">
                {editMode ? <>
                    <Textarea
                        value={dst}
                        onChange={(e) => {items[index].dst = e.target.value; setItems([...items])}}
                    />
                <Button id="savebutton" color="info" onClick={async () => {
                    setEditMode(false);
                    setSaving(true);
                    const value = document.querySelector("textarea#editor").value;
                    await saveItemEdit({id: item.id, dst: value, user});
                    if(onAudited) onAudited();
                    items[index].dst = value;
                    items[index].done = true;
                    setItems([...items]);
                    setSaving(false);
                }}>Save</Button>
                </> : dst}
            </div>
        </div>
        <div className="audit-src">
            <div><img src={en} alt="English" /></div>
            <div>{src}</div>
        </div>
    </CardBody>
</Card>
<ContextCard item={item} table={table} refkey={refkey} />
</>
}

const Textarea = ({ value, onChange }) => {
    const textareaRef = useRef(null);
    
    useEffect(() => {
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
        textareaRef.current.style.height = `${textareaRef.current.scrollHeight}px`;
      }
    }, [value]);
  
    return (
      <textarea
        id="editor"
        ref={textareaRef}
        value={value}
        onChange={onChange}
      />
    );
  };

function itemRules (item)
{
    [
        [/\$[0-9]+/ig,"…"],
        [/\{([^\|]+)\|([^\}]+)\}/ig, "$1"],
        [/\[([^\|]+)\|([^\]]+)\]/ig, "$1"],
        
    ].forEach(([from, to]) => {
        item.dst = item.dst.replace(from, to);
        item.src = item.src.replace(from, to);
    });

    return item;
}


function ContextCard({item, table, refkey})
{

    const [content, setContent] = useState(null);
    useEffect(() => {
        if(!item) return;
        getContext({table, guid: item.guid}).then(setContent);
    }, [item, table, refkey]);

    if(!content) return null;

    const renderMe = {
        bom_page: (content) => <PageContext content={content} />,
        bom_section: (content) => <SectionContext content={content} />,
        bom_people: (content) => <PeopleContext content={content} slug={item.guid} />,
        bom_places: (content) => <PlacesContext content={content} />,
        bom_text: (content) => <TextContext content={content} />,
        bom_narration: (content) => <RowChildContext content={content} kind="Synopsis" />,
        bom_connection: (content) => <RowChildContext content={content} kind="Connection" />,
        bom_capsulation: (content) => <RowChildContext content={content} kind="Capsulation" />,
    };

    if(content.error) return null;

    return <Card className="context-card">
        <CardBody>
            {renderMe[table] ? renderMe[table](content) : <pre>{JSON.stringify(content, null, 2)}</pre>}
        </CardBody>
    </Card>
}

function TextContext({content})
{
    const {text_content, text_images, text_people} = content;
    if(!text_content) return null;
    return <div style={{ display: 'flex', justifycontent: 'space-between' }}>
        <div style={{ width: '25%', flexShrink: 0 }}>
            <h3>Text Content</h3>
            <p>{text_content}</p>
        </div>
        {!!text_images.length && <div style={{ width: '45%', flexShrink: 0 }}>
            <h3>Text Images</h3>
            <div style={{ display: 'flex', justifycontent: 'center' , flexWrap: 'wrap'}}>
                <ContextImagePanel images={text_images} />
            </div>
        </div>}
        <div style={{ maxWidth: '50%'}}>
            <h3>Text People</h3>
                <div style={{display: 'flex', justifycontent: 'space-between', flexGrow:1, flexWrap: 'wrap'}}>
                <ContextPeoplePanel people={text_people} />
            </div>
        </div>
    </div>
}

function PeopleContext({content, slug, name})
{
    const {people_refs} = content;
    if(!people_refs) return null;
    return <div>
        <h3>People References</h3>
        <div style={{width: '10rem', float: 'left'}}>
        <h5>{slug}</h5>
        <img src={`${assetUrl}/people/${slug}`}  />

        </div>
        <table style={{textAlign: 'left'}}>
            <tbody>
                {people_refs.map((ref, index) => (
                    <tr key={index} style={{borderBottom: '1px solid #00000022'}}>
                        <td style={{textAlign: 'right', fontWeight: 'bold', color: '#00000055', paddingRight: '1rem', minWidth: '8rem'
                    }}>{ref.ref}</td>
                        <td>{ref.text}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    </div>
}
function PlacesContext({content})
{
    return null;

}

function PageContext ({content})
{
    const {section_titles, page_images, page_people} = content;
    if(!section_titles?.length) return null;
    return (
        <div style={{ display: 'flex', justifycontent: 'space-between' }}>
            <div style={{ width: '20%', flexShrink: 0 , textAlign: 'left' }}>
                <h3>Page Sections</h3>
                <ul style={{fontSize: '1.2rem', textAlign: 'left', fontWeight: 'bold'}}>
                {section_titles.map((title, index) => (
                    <li key={index}>{title}</li>
                ))}
                </ul>
            </div>
            {!!page_images.length && <div style={{ width: '50%', flexShrink: 0 }}>
                <h3>Page Images</h3>
                <div style={{ display: 'flex', justifycontent: 'center' , flexWrap: 'wrap'}}>
                    <ContextImagePanel images={page_images} />
                </div>
            </div>}
            <div style={{ maxWidth: '50%'}}>
                <h3>Page People</h3>
                    <div style={{display: 'flex', justifycontent: 'space-between', flexGrow:1, flexWrap: 'wrap'}}>
                    <ContextPeoplePanel people={page_people} />
                </div>
            </div>
        </div>
    );
}

function SectionContext ({content})
{
    const {narrations, section_images, section_people} = content;
    if(!narrations?.length) return null;
    return <div style={{ display: 'flex', justifycontent: 'space-between' }}>
        <div style={{ width: '25%', flexShrink: 0 }}>
            <h3>Section Narrations</h3>
            <ul style={{fontSize: '1.2rem', textAlign: 'left', fontWeight: 'bold'}}>
            {narrations.map((narration, index) => (
                <li key={index}>{narration}</li>
            ))}
            </ul>
        </div>
        {!!section_images.length && <div style={{ width: '45%', flexShrink: 0 }}>
            <h3>Section Images</h3>
            <div style={{ display: 'flex', justifycontent: 'center' , flexWrap: 'wrap'}}>
                <ContextImagePanel images={section_images} />
            </div>
        </div>}
        <div style={{ maxWidth: '50%'}}>
            <h3>Section People</h3>
                <div style={{display: 'flex', justifycontent: 'space-between', flexGrow:1, flexWrap: 'wrap'}}>
                <ContextPeoplePanel people={section_people} />
            </div>
        </div>
    </div>


}

// Context card for a synopsis / connection / capsulation: the section it sits in, the other
// items on the same section row (so the reviewer sees the surrounding text), and the people
// the section's verses mention.
export function RowChildContext({content, kind})
{
    const {section_title, passage = [], row_siblings = [], section_people = []} = content;
    if(!section_title && !passage.length && !row_siblings.length && !section_people.length) return null;
    return <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <div style={{ width: '50%', flexShrink: 0, paddingRight: '1rem' }}>
            <h3>{kind} in section</h3>
            {section_title ? <p style={{fontSize: '1.2rem', fontWeight: 'bold', textAlign: 'left'}}>{section_title}</p> : null}
            {!!passage.length && <>
                <h3>Passage</h3>
                {passage.map((p, index) => <p key={index} style={{textAlign: 'left'}}>{p}</p>)}
            </>}
            {!!row_siblings.length && <>
                <h3>Same row</h3>
                <ul style={{textAlign: 'left'}}>
                    {row_siblings.map((s, index) => (
                        <li key={index}><strong>{s.kind}:</strong> {s.text}</li>
                    ))}
                </ul>
            </>}
        </div>
        {!!section_people.length && <div style={{ maxWidth: '50%'}}>
            <h3>Section People</h3>
            <div style={{display: 'flex', justifyContent: 'space-between', flexGrow:1, flexWrap: 'wrap'}}>
                <ContextPeoplePanel people={section_people} />
            </div>
        </div>}
    </div>
}

function ContextImagePanel({images})
{
    return <>
        {images.map((image, index) => (
            <img 
                src={`${assetUrl}/art/${image}`} 
                alt={image} 
                style={{ 
                    height: '12rem',
                    width: '12rem',
                    objectFit: 'cover' 
                }} 
            />
        ))}
    </>
}

function ContextPeoplePanel({people})
{
    return <>
        {people.map((person, index) => (
            <div style={{ width: '50%', outline: '1px solid #00000055',  position: 'relative'}} key={index}>
            <img src={`${assetUrl}/people/${person.slug}`} alt={person} key={index} style={{width: '100%',}} />
            <div style={{
                position: 'absolute',
                height: '3rem',
                bottom: '0',
                background: '#00000055',
                color: '#fff',
                width: '100%',
                textAlign: 'center'
            }}>
                <strong>{person.name.replace(/\d+/ig,"")}</strong><br/><small>{person.title}</small>
            </div>
        </div>
        ))}
    </>

}


async function getContext({table, guid}) {

    const context = await translateApi({
        action: "context",
        table,
        guid,
        lang: determineLanguage()
    });
    return context.data;

};