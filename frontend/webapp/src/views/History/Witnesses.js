import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, Link } from 'react-router-dom';

import './Witnesses.css';
import HistorySourceCard from "./HistorySourceCard";
import { label } from '../../models/Utils';
import labelOr from "src/views/Home/tiles/_ds/labelOr";
import BoMOnlineAPI, { assetUrl } from 'src/models/BoMOnlineAPI';
import moment from 'moment';
import PageHeader from './ds/PageHeader';
import SubjectRail from './ds/SubjectRail';
import CardSkeleton from './ds/CardSkeleton';
import { displayDate } from './ds/formatDate';
import WitnessLifeHeatmap from './WitnessLifeHeatmap';
import { byCompositionDesc, compositionDate, groupByDecade, matchesYearMonth } from './witnessSources';
import Breadcrumb from "src/views/_Common/Breadcrumb/Breadcrumb";
import HistoryBreadcrumb from "./HistoryBreadcrumb";
import { useAppController } from "src/contexts/AppControllerContext";

// Masonry column counts by window width — the sources column sits beside a 280px
// rail, so tiers step down a little earlier than a full-width grid would.


import data, { WITNESSES } from './people';
export { WITNESSES };


const GROUP_LABELS = {
    "three-witnesses": "Three Witnesses",
    "eight-witnesses": "Eight Witnesses",
    "other-witnesses": "Other Sources",
};

const WitnessGrid = ({ witness, onPick }) => (
    <div className='witness-grid'>
        {Object.keys(data).map(groupKey => (
            <div key={groupKey} className='witness-group'>
                <div className='witness-group-label'>{GROUP_LABELS[groupKey] || groupKey}</div>
                {data[groupKey].map(w => {
                    const isCurrent = w.slug === witness.slug;
                    return (
                        <Link
                            key={w.slug}
                            to={`/history/witnesses/${w.slug}`}
                            className={`witness-option${isCurrent ? ' current' : ''}`}
                            aria-current={isCurrent ? 'page' : undefined}
                            onClick={onPick}
                        >
                            <img
                                className='witness-avatar'
                                src={`${assetUrl}/history/witnesses/people/${w.slug}.jpg`}
                                alt=''
                                aria-hidden='true'
                                loading='lazy'
                                onError={(e) => { e.target.style.visibility = 'hidden'; }}
                            />
                            <span className='witness-option-name'>{w.name}</span>
                        </Link>
                    );
                })}
            </div>
        ))}
    </div>
);

const WitnessBreadcrumbs = ({ witness }) => (
    <Breadcrumb>
        <Breadcrumb.Link to='/history'>History</Breadcrumb.Link>
        <Breadcrumb.Link to='/history/witnesses'>Witnesses</Breadcrumb.Link>
        <Breadcrumb.Dropdown label={witness.name}>
            {({ close }) => <WitnessGrid witness={witness} onPick={close} />}
        </Breadcrumb.Dropdown>
    </Breadcrumb>
);

const MONTHS_FULL = ['January', 'February', 'March', 'April', 'May', 'June',
                     'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * Render a `selectedYearMonth` key ("YYYY-MM" or bare "YYYY") for the filter
 * chip and the live region: "September 1945" for a month key, "1945" for a bare
 * year (the widened state -- see the chip's `yearOnlyInYear` widen button).
 */
const formatYearMonth = (ym) => {
    if (!ym) return '';
    const [y, m] = String(ym).split('-').map(n => parseInt(n, 10));
    return m ? `${MONTHS_FULL[m - 1]} ${y}` : `${y}`;
};

const MONTHS_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
                     'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Render a {year, month, precision} from compositionDate: "Sep 1945" when the
 * month is known, a bare "1940" when it is not. This -- not `displayDate`, which
 * formats `doc.date` -- is what the witness card's date must go through: the
 * witnesses archive's `date` column is corrupt on many rows (see witnessSources.js),
 * and compositionDate() is what already reads around that.
 */
const formatComposition = (comp) =>
    !comp ? '' : comp.month ? `${MONTHS_ABBR[comp.month - 1]} ${comp.year}` : `${comp.year}`;

/**
 * The date of the witness event itself (Three/Eight Witnesses, June 1829).
 * Both the hero's "Age in 1829" fact (`SingleWitness`) and the index page's
 * "Age N" chips (`preciseAge`) measure age against this single date — kept
 * as one constant so a future correction to the date can't update one
 * consumer and silently miss the other.
 */
const WITNESS_EVENT_DATE = '1829-06-28';

const SingleWitness = ({ witness, sourceSlug }) => {
    const appController = useAppController();

    const [sources, setSources] = useState(null);
    const [selectedYearMonth, setSelectedYearMonth] = useState(null);

    // A tab title of its own (blind audit archive witness-D5); a source popup
    // opened over the page sets its own title on top of this.
    useEffect(() => {
        if (witness?.name) document.title = `${witness.name} | ${label('home_title')}`;
    }, [witness?.name]);

    useEffect(() => {
        setSelectedYearMonth(null);
        if (!witness?.principalNames?.length) {
            setSources([]);
            return;
        }
        BoMOnlineAPI({
            history: { archive: "witnesses", principal: witness.principalNames }
        }).then(r => {
            const list = r.history || [];
            list.sort(byCompositionDesc);
            setSources(list);
        });
    }, [witness?.slug]);

    // replaceSlug: true when the popup auto-opens as part of landing on a
    // /:source deep link — its URL replaces the deep link rather than pushing a
    // second history entry, so one Back returns to wherever the link was tapped.
    const openSource = (doc, { replaceSlug = false } = {}) => {
        if (!appController || !doc) return;
        appController.functions.setPopUp({
            type: "history",
            ids: [doc.slug],
            popUpData: doc,
            underSlug: `history/witnesses/${witness.slug}`,
            vhtop: 10,
            ...(replaceSlug ? { replaceSlug: true } : {}),
        });
    };

    // Auto-open once per (witness, source). appController stays in the deps for
    // freshness, but setPopUp hands every consumer a NEW appController, so
    // without this guard the effect re-fired on each dispatch ("Maximum update
    // depth exceeded" — a blank app on every /:source deep link).
    const autoOpened = useRef(null);
    useEffect(() => {
        if (!sourceSlug || !sources?.length || !appController) return;
        const key = `${witness?.slug}/${sourceSlug}`;
        if (autoOpened.current === key) return;
        const doc = sources.find(s => s.slug === sourceSlug);
        if (!doc) return;
        autoOpened.current = key;
        openSource(doc, { replaceSlug: true });
    }, [sourceSlug, sources, appController, witness?.slug]);

    const visibleSources = useMemo(() => {
        if (!sources) return null;
        if (!selectedYearMonth) return sources;
        return sources.filter(s => matchesYearMonth(s, selectedYearMonth));
    }, [sources, selectedYearMonth]);

    const witnessAge = witness?.birthday ? moment(WITNESS_EVENT_DATE).diff(moment(witness.birthday), 'years') : null;


    return <div className="container" style={{ display: 'block' }}>
        <div id="page" className='single-witnesses hx'>
            <WitnessBreadcrumbs witness={witness} />

            <div className='witness-layout'>
                <SubjectRail
                    slug={witness.slug}
                    alt={witness.name}
                    name={witness.name}
                    facts={[
                        ['Born', witness.birthday && displayDate(witness.birthday)],
                        ['Age in 1829', witnessAge],
                        ['Excommunicated', witness.excommunication && displayDate(witness.excommunication)],
                        ['Died', witness.deathday && displayDate(witness.deathday)],
                    ]}
                    bio={witness.bio
                        ? witness.bio
                        // no bio yet: say what the page holds, not a "coming soon" stub (blind audit R5 witness-D5).
                        // No name here: the breadcrumb and the h1 right above already say it, and most
                        // sources are accounts ABOUT the witness, not statements by them.
                        : <span className='witness-bio-placeholder'>Accounts by and about this witness, newest first.</span>}
                />
                <main className='witness-sources'>
                    {/* Reserve the heatmap's space while sources are in flight so the cards below
                        don't jump down mid-load. `sources === null` is specifically the in-flight
                        state: it is set to `[]` synchronously for a witness with no
                        `principalNames` (no fetch happens, so no heatmap will ever render), and
                        asynchronously to the fetched list otherwise. A witness whose fetch
                        resolves to zero rows lands on `sources.length === 0` after loading --
                        rendering neither skeleton nor heatmap, since there is nothing to plot. */}
                    {sources === null && <div className='witness-life-heatmap-skeleton' aria-hidden='true' />}
                    {sources && sources.length > 0 && (
                        <WitnessLifeHeatmap
                            witness={witness}
                            sources={sources}
                            selectedYearMonth={selectedYearMonth}
                            onSelectYearMonth={setSelectedYearMonth}
                        />
                    )}
                    {/* Announcement lives in its own PERMANENTLY-mounted node, separate from the
                        visible chip below. ARIA live regions announce on a text mutation *inside an
                        already-present node* -- a role="status" element that is itself freshly
                        inserted into the DOM (as the chip is, rendering only when selectedYearMonth
                        is set) is a different event, and VoiceOver/Safari and some JAWS/NVDA
                        combinations do not reliably announce it. This node exists from first paint
                        with empty text, so only its content ever changes. */}
                    <div role='status' aria-live='polite' className='visually-hidden'>
                        {selectedYearMonth
                            ? `Showing ${formatYearMonth(selectedYearMonth)}, ${visibleSources ? visibleSources.length : 0} source${visibleSources && visibleSources.length === 1 ? '' : 's'}`
                            : ''}
                    </div>

                    {selectedYearMonth && (() => {
                        // Month filtering is month-strict (see witnessSources.js matchesYearMonth),
                        // so a cell's count always equals the card count. Year-only sources from the
                        // same year are unreachable that way -- this chip is how they stay findable.
                        // Selecting the bare year widens to both precisions.
                        const selectedYear = String(selectedYearMonth).split('-')[0];
                        const isMonthView = String(selectedYearMonth).includes('-');
                        const yearOnlyInYear = isMonthView && sources
                            ? sources.filter(s => {
                                  const c = compositionDate(s);
                                  return c && c.precision === 'year' && String(c.year) === selectedYear;
                              }).length
                            : 0;
                        return (
                            <div className='witness-sources-head'>
                                <div className='witness-filter-chip'>
                                    <span>
                                        Showing <strong>{formatYearMonth(selectedYearMonth)}</strong>
                                        {' · '}{visibleSources ? visibleSources.length : 0} source
                                        {visibleSources && visibleSources.length === 1 ? '' : 's'}
                                    </span>
                                    {yearOnlyInYear > 0 && (
                                        <button type='button' className='chip-widen'
                                                onClick={() => setSelectedYearMonth(selectedYear)}>
                                            {yearOnlyInYear} more dated {selectedYear} without a month — show them
                                        </button>
                                    )}
                                    <button type='button' onClick={() => setSelectedYearMonth(null)}>
                                        Show all sources
                                    </button>
                                </div>
                            </div>
                        );
                    })()}
                    {sources === null && <CardSkeleton density="reading" count={2} controls={false} />}
                    {sources && sources.length === 0 && (
                        <div className='witness-sources-empty'>No sources available for this witness.</div>
                    )}
                    {visibleSources && visibleSources.length === 0 && sources && sources.length > 0 && (
                        <div className='witness-sources-empty'>
                            <p>No sources in {formatYearMonth(selectedYearMonth)}.</p>
                            <button type='button' className='btn btn-link'
                                    onClick={() => setSelectedYearMonth(null)}>
                                Show all sources
                            </button>
                        </div>
                    )}
                    {visibleSources && visibleSources.length > 0 && (
                        // One continuous two-column flow, newest first, instead of a
                        // full-width section per decade: a decade with one (or an odd
                        // number of) sources used to end on a half-empty row. The first
                        // card of each decade carries the decade heading in its own
                        // subgrid row, so cards that share a row still top-align.
                        <div className='witness-source-decades'>
                            {groupByDecade(visibleSources).flatMap(group =>
                                group.sources.map((doc, i) => (
                                    <div key={doc.slug || `${group.label}-${i}`}
                                         className={`witness-source-item${i === 0 ? ' starts-decade' : ''}`}>
                                        {i === 0
                                            ? <h2 className='witness-decade-label'>{group.label}</h2>
                                            : <div className='witness-decade-spacer' aria-hidden='true' />}
                                        <HistorySourceCard
                                            doc={doc}
                                            variant="witness"
                                            // Not `displayDate` (which formats `doc.date` directly) --
                                            // ignores its argument and formats this doc's own
                                            // compositionDate() instead, since `doc.date` is corrupt
                                            // on many witness rows.
                                            displayDate={() => formatComposition(compositionDate(doc))}
                                            // "In his own words" only when the speaker is this witness
                                            // (or a group statement they signed), not any firsthand voice.
                                            subject={witness.principalNames}
                                            ownWordsLabel={witness.pronoun === 'her' ? 'In her own words' : undefined}
                                            onOpen={openSource}
                                        />
                                    </div>
                                ))
                            )}
                        </div>
                    )}
                </main>
            </div>
        </div>
    </div>;
};


/**
 * Bare "YYYY" birthdays in `data` are placeholders standing in for an unknown
 * exact date, not a real (if imprecise) date — e.g. Hiram Page's "1800".
 * Expressed as what is actually being tested (a whole-string 4-digit year),
 * not as a length coincidence: "1800-01-27" is 10 characters and "1800 "
 * (stray trailing space) would wrongly slip past a bare length check while
 * still parsing to a valid, silently-fabricated age. Mirrors the year-prefix
 * regex parsing `witnessSources.js`'s `parseYearMonth` already uses, rather
 * than inventing a second, looser date-shape idiom.
 */
const isYearOnlyPlaceholder = (birthday) => /^\d{4}$/.test(String(birthday).trim());

/** Year-only birthdays in `data` are placeholders, not real dates — no age is claimed for them. */
const preciseAge = (birthday) => {
    if (!birthday || isYearOnlyPlaceholder(birthday)) return null;
    const age = moment(WITNESS_EVENT_DATE).diff(moment(birthday), 'years');
    return Number.isNaN(age) ? null : age;
};

/**
 * Oldest first at the time of the witness event. Sorts a copy — `data` is
 * module state. Assumes every entry has a birthday; add a guard here if a
 * future entry omits one — `moment(undefined)` resolves to *now*, not NaN,
 * so a missing birthday would silently sort that witness in as freshly born
 * rather than crashing or landing at a NaN-tolerant fallback position.
 */
const byAgeAtEvent = (a, b) =>
    moment(a.birthday).valueOf() - moment(b.birthday).valueOf();

/**
 * One index-page group (Three/Eight/Other). Hoisted because the three group
 * blocks were otherwise identical apart from heading/subtitle/trailing content.
 *
 * `[...data[groupKey]].sort(...)` sorts a COPY — the old inline
 * `data[groupKey].sort((b, a) => ...)` sorted the module-level array in place
 * on every render, which also silently reordered `WitnessBreadcrumbs`'s
 * dropdown menu (it reads from this same `data` object).
 */
const WitnessGroup = ({ groupKey, heading, subtitle, children }) => (
    <div className={groupKey}>
        <h4>{heading}</h4>
        <h5>{subtitle}</h5>
        <div className='witness-container'>
            {[...data[groupKey]].sort(byAgeAtEvent).map(w => {
                const age = preciseAge(w.birthday);
                return (
                    <div key={w.slug} className='witness'>
                        <Link to={`/history/witnesses/${w.slug}`}>
                            <img src={`${assetUrl}/history/witnesses/people/${w.slug}.jpg`}
                                 alt={w.name} className='witness-image' />
                            <div className='witness-name'>{w.name}</div>
                            {age !== null && <div className='witness-age'>Age {age}</div>}
                        </Link>
                    </div>
                );
            })}
        </div>
        {children}
    </div>
);

const Witnesses = () => {

    const { witness, source } = useParams();
    // the English labels row is a placeholder ("Title Witnesses"); other
    // languages carry a real translation (blind R7 witness-D5)
    const indexTitle = ((t) => (/^title witnesses$/i.test(String(t).trim()) ? "The Witnesses" : t))(
        labelOr("title_witnesses", "The Witnesses"));
    // the index's own tab title (a single witness sets its own below)
    // site name in the deps: Main.js resets the title to it once the labels
    // load, so the index re-asserts its own after that render
    const siteName = label('home_title');
    useEffect(() => {
        if (!witness) document.title = `${indexTitle} | ${siteName}`;
    }, [witness, indexTitle, siteName]);
    if (witness) {
        const dataKeys = Object.keys(data);
        const witnessData = dataKeys.map(key => data[key].find(w => w.slug === witness)).find(w => w);
        if (!witnessData) return <div className="container"><div id="page"><Link to='/history/witnesses' className='btn btn-primary'>Back</Link><p>Witness not found.</p></div></div>;
        // Key on the slug so switching subjects REMOUNTS the whole view: state resets
        // (sources → null → loading) and the portrait <img> is a fresh element, so no
        // stale content lingers from the previous witness until the new data hydrates.
        return <SingleWitness key={witnessData.slug} witness={witnessData} sourceSlug={source} />;
    }
    return (
        <div className="container " style={{ display: 'block' }}>
            <div id="page" className='witnesses' >
                <HistoryBreadcrumb sectionKey="witnesses" />
                {/* the page's one h1 (h3-sized): label() echoed the missing
                    key as "Title Witnesses" (blind R7 witness-D5) */}
                <PageHeader title={indexTitle} />
                <WitnessGroup
                    groupKey='three-witnesses'
                    heading='Three Witnesses'
                    subtitle='Heard the voice of God • Saw an angel • Saw the plates • Saw the engravings'
                >
                    <div className='witness-statement'>
                        <p>Be it known unto all nations, kindreds, tongues, and people, unto whom this work shall come:</p> <ul> <li>We, through the grace of God the Father, and our Lord Jesus Christ, have <b>seen the plates</b> which contain this record: <ul> <li>A record of the people of Nephi.</li> <li>A record of the Lamanites, their brethren.</li> <li>A record of the people of Jared, who came from the tower of which hath been spoken.</li> </ul> </li> <li>We know they have been translated by the gift and power of God, for <b>his voice hath declared it unto us</b>; wherefore we know of a surety that the work is true.</li> <li>We also testify that we have <b>seen the engravings</b> upon the plates: <ul> <li>Shown unto us by the power of God, and not of man.</li> </ul> </li> <li>We declare with words of soberness, that <b>an angel of God came down</b> from heaven: <ul> <li>Brought and laid before our eyes, that <b>we beheld and saw the plates</b>.</li> <li><b>Saw the engravings</b> thereon.</li> <li>By the grace of God the Father, and our Lord Jesus Christ, <b>we beheld</b> and bear record that these things are true.</li> </ul> </li> <li>The voice of the Lord commanded us that we should bear record of it; wherefore, to be obedient unto the commandments of God, we bear testimony of these things.</li> </ul> <p>If we are faithful in Christ:</p> <ul> <li>We shall rid our garments of the blood of all men.</li> <li>Be found spotless before the judgment-seat of Christ.</li> <li>Shall dwell with him eternally in the heavens.</li> </ul> <p>And the honor be to the Father, and to the Son, and to the Holy Ghost, which is one God. Amen.</p>
                    </div>
                </WitnessGroup>
                <hr/>
                <WitnessGroup
                    groupKey='eight-witnesses'
                    heading='Eight Witnesses'
                    subtitle='Saw the plates • Handled the plates • Saw the engravings'
                >
                    <div className='witness-statement'>
                        <p>Be it known unto all nations, kindreds, tongues, and people, unto whom this work shall come:</p>
                        <ul><li>That Joseph Smith, Jun., the translator of this work, has <b>shown unto us the plates</b> of which hath been spoken, which have the appearance of gold;
                            <ul><li>and as many of the leaves as the said Smith has translated <b>we did handle with our hands</b>;</li><li> and we also <b>saw the engravings</b> thereon,</li><li> all of which has the appearance of ancient work,</li><li> and of curious workmanship.</li></ul></li>
                        <li>And this we bear record with words of soberness, that the said Smith has shown unto us, for <b>we have seen and hefted</b>, and know of a surety that the said Smith has got the plates of which we have spoken.</li>
                        <li>And we give our names unto the world, to witness unto the world that which we have seen.</li><li> And we lie not, God bearing witness of it.</li>
                        </ul>
                    </div>
                </WitnessGroup>
                <hr/>
                <WitnessGroup
                    groupKey='other-witnesses'
                    heading='Other Sources'
                    subtitle='Had various experiences with the plates or with Joseph while in possession of the plates'
                />
            </div>
        </div>
    );
};

export default Witnesses;