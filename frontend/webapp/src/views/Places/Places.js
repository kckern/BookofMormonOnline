/** @format */

import { useState, useEffect } from "react";
import useListFetch from "src/models/useListFetch";
import { ListError, ListEmpty } from "../_Common/ListStatus";
import { assetUrl } from "src/models/BoMOnlineAPI"
import { Spinner } from "../_Common/Loader";
import Masonry from "react-masonry-css"
import { isMobile, label, processName, replaceNumbers } from "src/models/Utils"
import { Link, useLocation } from "react-router-dom";
import { useLegacyParams } from "src/models/routeParams";
import { Card, CardHeader, CardBody, CardFooter } from "reactstrap";
import "./Places.css"
import "../People/People.css"



import brown from "../People/svg/brown.svg";
import green from "../People/svg/green.svg";
import blue from "../People/svg/blue.svg";
import yellow from "../People/svg/yellow.svg";
import black from "../People/svg/black.svg";
import grey from "../People/svg/grey.svg";
import orange from "../People/svg/orange.svg";
import red from "../People/svg/red.svg";


import nation from "../People/svg/nation.svg";
import land from "../People/svg/land.svg";
import city from "../People/svg/city.svg";
import town from "../People/svg/town.svg";
import geographic_feature from "../People/svg/geographic_feature.svg";
import geo_other from "../People/svg/other.svg";
import { useAppController } from "src/contexts/AppControllerContext";
import FilterPanel from "src/views/_Common/FilterPanel/FilterPanel";

function PlacesComponent() {
  const appController = useAppController();
  useEffect(() => { document.title = label("menu_places") + " | " + label("home_title"); }, [])
  const { list: PlaceList, error: listError, retry } = useListFetch("placeList")

  const [placeFilters, setFilter] = useState({
    location: null,
    type: null,
    occupants: null,
    search: null,
  })

  const match = { params: useLegacyParams(), url: useLocation().pathname }
  useEffect(() => {
    if (match?.params?.placeName) {
      appController.functions.setPopUp({
        type: "places",
        ids: [match.params.placeName],
        underSlug: "places",
      })
    }
  }, [match?.params?.placeName])

  const breakpointColumnsObj = {
    default: 8,
    1600: 7,
    1400: 6,
    1200: 5,
    1000: 4,
    800: 3,
    600: 2,
    400: 2
  }


  const occupantBadges = (string) => {
    var reps = {
      N: label("nephites"),
      J: label("jaredites"),
      L: label("lamanites"),
      I: label("israelites"),
      G: label("gadiantons"),
      M: label("mulekites"),
    }
    return string
      .split("")
      .map((l, index) =>
        reps[l] ? <span key={index} className={"IdBadge " + l}>{reps[l]}</span> : null
      )
  }
  const geoBadges = (string) => {
    var reps = {
      Z: label("land_of_zarahemla"),
      D: label("land_of_desolation"),
      N: label("land_of_nephi"),
      W: label("old_world"),
      B: label("land_bountiful"),
      O: null,
    }
    return string
      .split("")
      .map((l, index) => <span key={index} className={"location " + l}>{reps[l]}</span>)
  }
  const typeIcon = (string) => {
    var reps = {
      C: (key) => <img key={key} src={city} alt={label("city")} />,
      G: (key) => <img key={key} src={geographic_feature} alt={label("geographic_feature")} />,
      L: (key) => <img key={key} src={land} alt={label("land")} />,
      T: (key) => <img key={key} src={town} alt={label("town")} />,
      N: (key) => <img key={key} src={nation} alt={label("nation")} />,
      O: (key) => <img key={key} src={geo_other} alt={label("geo_other")} />,
    }
    return string?.split("")?.map((l, index) => reps[l]?.(index) || l)
  }

  const handleClick = (id, e) => {
    e.preventDefault()
    appController.functions.setPopUp({ type: "places", ids: [id],
    underSlug: "places", })
  }

  const filters = (item) => {
    let search = placeFilters.search
      ? new RegExp(placeFilters.search, "gi").test(item.name)
      : true
    let location = placeFilters.location
      ? testFilter(placeFilters, item, "location")
      : true
    let occupants = placeFilters.occupants
      ? testFilter(placeFilters, item, "occupants")
      : true
    let type = placeFilters.type ? testFilter(placeFilters, item, "type") : true
    return search && location && occupants && type
  }

  const testFilter = (filter, item, type) => {
    let filterString = filter[type]
    let itemString = item[type]
    let letters = itemString.split("")
    let matches = letters
      .map((l) => filterString.match(new RegExp(l, "gi")))
      .filter((m) => m)
    return filterString.split("").length === matches.length ? true : false
  }



  return (
    <div className='container noselect' style={{ display: "block" }}>
      <div id='page'>
        <h3 className='title lg-4 text-center'>{label("title_places")}</h3>
        <PlaceFilters  setFilter={setFilter} placeFilters={placeFilters} resultCount={PlaceList ? PlaceList.filter(filters).filter((p) => p.slug).length : undefined} />
        {listError ? <ListError onRetry={retry} /> : null}
        <div className='PlaceList'>
          {PlaceList && !PlaceList.some(p => p && p.slug && filters(p)) ? <ListEmpty /> : null}
          <Masonry
            breakpointCols={breakpointColumnsObj}
            className='my-masonry-grid'
            columnClassName='my-masonry-grid_column'
          >
            {PlaceList ? (
              PlaceList.filter(filters).filter(p=>p.slug).map((place, i) => (

                <Link
                  key={i}
                  to={"/places/" + place.slug}
                  onClick={(e) => handleClick(place.slug, e)}
                >
                  <Card key={i}>
                    <CardHeader className='text-center'>
                      <h5> {processName(place.name)} </h5>
                    </CardHeader>
                    <CardBody
                      className='placeInfo'
                      style={{
                        backgroundImage:
                          `url(${assetUrl}/places/` +
                          place.slug +
                          ")",
                      }}
                    >
                        {!geoBadges(place.location) ? null : (
                          <div className='location'>
                            {geoBadges(place.location)}
                          </div>
                        )}
                        <div className='info'> {replaceNumbers(place.info)} </div>
                    </CardBody>
                    <CardFooter className='text-center'>
                      <div className="labels">{occupantBadges(place.occupants)}</div>
                      <div className="icons">{typeIcon(place.type)}</div>
                    </CardFooter>
                  </Card>
                </Link>
              ))
            ) : (listError ? null : <Spinner top={(isMobile())? "50vh" : "60vh"} />)}
          </Masonry>
        </div>
      </div>
    </div>
  )
}


export default PlacesComponent

export function PlaceFilters({ setFilter, placeFilters, resultCount }) {
  const appController = useAppController();
  const { placeList } = appController.preLoad;

  const filterSections = {
    occupants: {
      title: label("occupants"),
      key: "occupants",
      filters: [
        { label: <span><img className="dot" src={grey} alt="" /> {label("biblical_israelite")}</span>, tag: "I" },
        { label: <span><img className="dot" src={yellow} alt="" /> {label("jaredite")}</span>, tag: "J" },
        { label: <span><img className="dot" src={green} alt="" /> {label("nephite")}</span>, tag: "N" },
        { label: <span><img className="dot" src={blue} alt="" /> {label("lamanite")}</span>, tag: "L" },
        { label: <span><img className="dot" src={orange} alt="" /> {label("mulekite")}</span>, tag: "M" },
        { label: <span><img className="dot" src={red} alt="" /> {label("gadianton")}</span>, tag: "G" },
        { label: <span><img className="dot" src={black} alt="" /> {label("other")}</span>, tag: "O" },
      ],
    },
    location: {
      title: label("greater_locale"),
      key: "location",
      filters: [
        { label: <span><img className="dot" src={brown} alt="" /> {label("land_of_first_Inheritance")}</span>, tag: "F" },
        { label: <span><img className="dot" src={red} alt="" /> {label("land_of_nephi")}</span>, tag: "N" },
        { label: <span><img className="dot" src={blue} alt="" /> {label("land_of_zarahemla")}</span>, tag: "Z" },
        { label: <span><img className="dot" src={green} alt="" /> {label("land_bountiful")}</span>, tag: "B" },
        { label: <span><img className="dot" src={yellow} alt="" /> {label("land_of_desolation")}</span>, tag: "D" },
        { label: <span><img className="dot" src={grey} alt="" /> {label("old_world")}</span>, tag: "W" },
        { label: <span><img className="dot" src={black} alt="" /> {label("geo_other")}</span>, tag: "O" },
      ],
    },
    type: {
      title: label("geo_type"),
      key: "type",
      filters: [
        { label: <span><img src={nation} alt="" />{label("nation")}</span>, tag: "N" },
        { label: <span><img src={land} alt="" />{label("land")}</span>, tag: "L" },
        { label: <span><img src={city} alt="" />{label("city")}</span>, tag: "C" },
        { label: <span><img src={town} alt="" />{label("town")}</span>, tag: "T" },
        { label: <span><img src={geographic_feature} alt="" />{label("geographic_feature")}</span>, tag: "G" },
        { label: <span><img src={geo_other} alt="" />{label("geo_other")}</span>, tag: "O" },
      ],
    },
  };

  const axes = [filterSections.occupants, filterSections.location, filterSections.type].map((s) => ({
    name: s.key,
    title: s.title,
    options: s.filters.map((f) => ({ tag: f.tag, label: f.label })),
  }));

  const value = {
    occupants: (placeFilters.occupants || "").split(""),
    location: (placeFilters.location || "").split(""),
    type: (placeFilters.type || "").split(""),
  };

  const onChange = (next) =>
    setFilter({
      ...placeFilters,
      occupants: next.occupants.join("") || null,
      location: next.location.join("") || null,
      type: next.type.join("") || null,
    });

  const selectItemHandler = (slug) =>
    appController.functions.setPopUp({ type: "places", ids: [slug], underSlug: "places" });

  return (
    <FilterPanel
      heading={label("selectors")}
      axes={axes}
      value={value}
      onChange={onChange}
      resultCount={resultCount}
      search={{
        placeholder: "search_for_a_place",
        preLoadData: placeList,
        testFieldNames: { primary: "name", secondary: "info" },
        assetName: "places",
        selectItemHandler,
      }}
    />
  );
}
