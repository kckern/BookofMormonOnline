

import React, { useEffect, useMemo, useState } from 'react';
import { useLocation } from "react-router-dom";
import { useLegacyParams } from "src/models/routeParams";

import "./History.css"

import CardGrid from './ds/CardGrid';
import FilterBar from './ds/FilterBar';
import PageHeader from './ds/PageHeader';
import CardSkeleton from './ds/CardSkeleton';
import { displayDate } from './ds/formatDate';
import BoMOnlineAPI from 'src/models/BoMOnlineAPI';
import { label } from 'src/models/Utils';

import moment from 'moment';
import ReactMarkdown from "react-markdown";
import { history } from 'src/models/routeHistory';
import { useAppController } from "src/contexts/AppControllerContext";
import HistoryBreadcrumb from "./HistoryBreadcrumb";
import HistorySourceCard from "./HistorySourceCard";


function History() {
  const appController = useAppController();


  useEffect(() => { document.title = label("menu_history") + " | " + label("home_title"); }, [])


  const match = { params: useLegacyParams(), url: useLocation().pathname };
  const [dateFilter, setDate] = useState(1829);
  const [docList, setDocList] = useState(null);
  const [introText, setIntro] = useState(null);


  var lowEnd = 1829;
  var highEnd = 1844;
  var range = [];
  while (lowEnd <= highEnd) {
    range.push(lowEnd++);
  }
  range.push((lowEnd++)+"+");

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const yearTip = useMemo(() => {
    const map = {};
    for (const r of range) {
      const isBucket = typeof r === "string";
      const min = isBucket ? parseInt(r, 10) : r;
      const cands = (docList || []).filter((d) => {
        if (!d.mini_quote) return false;
        return isBucket ? Number(d.year) >= min : Number(d.year) === r;
      });
      if (!cands.length) continue;
      const d = cands[Math.floor(Math.random() * cands.length)];
      const q = String(d.mini_quote).trim();
      map[r] = d.source ? `“${q}” — ${d.source}` : `“${q}”`;
    }
    return map;
  }, [docList]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    BoMOnlineAPI({ history: { archive: "reception" }, markdown: "history" }).then(r => {
      setDocList(r.history); 
      setIntro(r.markdown.history.markdown);
    
      if(match.params.slug){
        if(/^[0-9+]+$/.test(match.params.slug))
        {
          setDate(parseInt(match.params.slug));
        }
        else{
          let item = r.history.filter(i=>i.slug===match.params.slug).shift();
          const yearPrefix = match.params.slug.substr(0,4);
          if (/^\d{4}$/.test(yearPrefix)) setDate(parseInt(yearPrefix));
          appController.functions.setPopUp({
            type: "history",
            ids: [match.params.slug],
            popUpData: item || { slug: match.params.slug },
            underSlug: `history/${yearPrefix}`,
            vhtop: 10
          })
        }

      }
    
    })
  }, [])


  // Correct as-is: this view fetches archive:"reception", whose `date` column is
  // clean (verified — 0 of 580 rows diverge from `year`), so reading it directly
  // is safe here.
  //
  // If you consolidate this view with the Witnesses view (they already share
  // .historycard CSS), do NOT carry this formatter over: the witnesses archive's
  // `date` is corrupt on 76 rows. `compositionDate` in ./witnessSources.js
  // resolves dates for BOTH archives, dispatching on the row's `archive` field,
  // and is what a shared card should call.
  const contents = (!docList) ? <CardSkeleton /> : <div className="history">

    <FilterBar
      label={label("history")}
      required
      options={range.map(r => ({ value: r, label: label("year_format", [r]), title: yearTip[r] || undefined }))}
      value={dateFilter}
      onChange={(r) => setDate(() => {
        history.push("/history/reception/" + r);
        return r;
      })}
    />

    <div className="historicaldocs">
      <CardGrid density="dense" count={docList.filter(i => i.year === dateFilter).length}>
        {docList.filter(i => i.year === dateFilter).map((doc, i) => (
          <HistorySourceCard
            key={i}
            doc={doc}
            variant="reception"
            displayDate={displayDate}
            onOpen={(d) => appController.functions.setPopUp({
              type: "history",
              ids: [d.slug],
              popUpData: d,
              vhtop: 10,
              underSlug: `history/${match.params.slug?.substr(0, 4) || dateFilter}`,
            })}
          />
        ))}
      </CardGrid>
    </div>
  </div>

  return (
    <div className="container " style={{ display: 'block' }}>
      <div id="page" className="hx">
        <HistoryBreadcrumb sectionKey="reception" />
        <PageHeader title={label("title_history")} />
        <div className='archive_intro'><ReactMarkdown linkTarget={'_blank'}>{introText}</ReactMarkdown></div>
        {contents}
      </div>
    </div>);

}

export default History;