/** @format */

import { normalizeVal } from "./Cache"

const queries = {
  person: (ids) => {
    return {
      type: "person",
      key: "slug",
      val: ids,
      query:
        q("person", "slug", ids) +
        `{
                slug
                name
                title
                classification
                unit
                date
                description
                relations {
                    relation
                    person {
                        name
                        slug
                        title
                    }
                }
                xrels {
                    rel
                    srcweight
                    dst_type
                    dst_slug
                    dst_name
                    dst_title
                    note
                    verse_id
                    direction
                }
                index {
                    slug
                    ref
                    text
                }
            } `,
    }
  },
  personList: (ids) => {
    return {
      type: "personList",
      key: "slug",
      val: ids,
      query:
        q("personList: person", "slug", ids) +
        `{
                slug
                name
                title
                classification
                identification
                unit
                date 
            }`,
    }
  },
  places: (ids) => {
    return {
      type: "places",
      key: "slug",
      val: ids,
      query:
        q("place", "slug", ids) +
        `{
                slug
                name
                info
                occupants
                type
                location
                description
                maps{
                    slug
                    name
                }
                xrels {
                    rel
                    srcweight
                    dst_type
                    dst_slug
                    dst_name
                    dst_title
                    note
                    verse_id
                    direction
                }
                index {
                    slug
                    ref
                    text
                }
            }`,
    }
  },
  placeList: (ids) => {
    return {
      type: "placeList",
      key: "slug",
      val: ids,
      query:
        q("placeList: place", "slug", ids) +
        `{
                slug
                name
                label
                info
                occupants
                type
                location
            }`,
    }
  },
  matter: (ids) => {
    return {
      type: "matter",
      key: "slug",
      val: ids,
      query:
        q("matter", "slug", ids) +
        `{
                slug
                name
                subtitle
                category
                specificity
                usage
                era
                provenance
                aliases
                tags
                description
                weight
                verse_id
                index {
                    slug
                    ref
                    verse_id
                    text
                }
                xrels {
                    rel
                    srcweight
                    dst_type
                    dst_slug
                    dst_name
                    dst_title
                    note
                    verse_id
                    direction
                }
            }`,
    }
  },
  group: (ids) => {
    return {
      type: "group",
      key: "slug",
      val: ids,
      query:
        q("group", "slug", ids) +
        `{
                slug
                name
                xrels {
                    rel
                    srcweight
                    dst_type
                    dst_slug
                    dst_name
                    dst_title
                    note
                    verse_id
                    direction
                }
            }`,
    }
  },
  matterList: (ids) => {
    return {
      type: "matterList",
      key: "slug",
      val: ids,
      query:
        q("matterList: matter", "slug", ids) +
        `{
                slug
                name
                subtitle
                verse_id
                form_group
                form
                subform_label
                era_culture
                nrefs
                category
                branch
                era
                provenance
                specificity
                usage
                weight
            }`,
    }
  },
  passagenotes: (verse_ids) => {
    return {
      type: "passagenotes",
      key: "verse_ids",
      val: verse_ids,
      query: q("passagenotes", "verse_ids", verse_ids) +
        `{
                commentary {
                    id
                    title
                    preview
                    reference
                }
                people {
                    name
                    slug
                    title
                }
                places {
                    name
                    info
                    slug
                }
                matters {
                    slug
                    name
                    subtitle
                    category
                }
                images {
                    title
                    file
                    artist
                }
                chiasmus {
                    chiasmus_id
                    title
                    reference
                    scheme
                }
                refs {
                    verse_id
                    ref
                    type
                    significant
                }
                xrels {
                    rel
                    src_type
                    src_slug
                    src_name
                    dst_type
                    dst_slug
                    dst_name
                    note
                    verse_id
                }
            }`,
    }
  },
  page: (ids) => {
    return {
      type: "page",
      key: "slug",
      val: ids,
      query:
        q("page", "slug", ids) +
        `{
                title
                slug
                sections {
                  title
                  slug
                  rows {
                    weight
                    type
                    narration {
                      description
                      #timeline
                      text {
                        guid
                        slug
                        heading
                        content
                        chrono
                        duration
                        quotes {
                          parent
                          parentSlug
                          slug
                          heading
                          content
                          duration
                        }
                        people {
                          slug
                          name
                          title
                        }
                        places {
                          slug
                          name
                          info
                        }
                        refs {
                          verse_id
                          ref
                          type
                          significant
                        }
                        notes {
                          id
                          title
                          text
                          verse_id
                          source
                        }
                      }
                    }
                    connection {
                      isPage
                      type
                      text
                      slug
                    }
                    capsulation {
                      description
                      reference
                      slug
                    }
                  }
                }
              }`,
    }
  },
  scripture: (scripture_reference) => {
    return {
      type: "scripture",
      key: "scripture_reference",
      val: scripture_reference,
      query: q("scripture", "ref", scripture_reference) +
        `{
                ref
                passages{
                    reference
                    heading
                    verses{
                        verse
                        verse_id
                        text
                    }
                }
            }`,
    }

  },
  verses: (verse_ids) => {
    return {
      type: "verses",
      key: "verse_ids",
      val: verse_ids,
      // The server returns rows in ITS order (by verse_id), not the request's:
      // key each row by its own id or an unsorted request poisons the cache
      // ("verses.13151" → Exodus 10:22) and the Bible reader spins forever.
      keyFn: (row) => row.verse_id,
      query: q("verses", "verse_ids", verse_ids) +
        `{
                  verse_id
                  reference
                  heading
                  text
            
            }`,
    }

  },
  versehighlights: (verse_pairs) => {
    return {
      type: "versehighlights",
      key: "verse_pairs",
      val: verse_pairs,
      // The server returns one row per pair THAT HAS a highlight and may drop or
      // reorder rows, so key each row by its OWN ids (matching the input pair's
      // "<bom>,<bible>" string) instead of by input position — otherwise a
      // dropped early pair mis-keys every later highlight onto the wrong verse.
      keyFn: (row) => `${row.bom_verse_id},${row.bible_verse_id}`,
      query: q("versehighlights", "verse_pairs", verse_pairs) +
        `{
                isQuote
                bom_verse_id
                bible_verse_id
                bom_highlight
                bible_highlight
            }`,
    }
  },

  read: (ref) => {
    return {
      type: "read",
      key: "ref",
      val: ref,
      query: q("read", "ref", ref) +
        `{
            ref
            verse_id
            verse_count
            prev_ref
            next_ref
            sections {
                ref
                heading
                verse_id
                verse_count
                blocks {
                    ref
                    verse_id
                    verse_count
                    person_slug
                    voice
                    lines {
                        ref
                        verse_num
                        verse_id
                        text
                        format
                    }
                }
            }
          }`,
    }


  },


  chiasmus: () => {
    //{ chiasmus { chiasmus_id reference scheme } }
    return {
      type: "chiasmus",
      key: "guid",
      val: false,
      query:
        q("chiasmus", "id", [null]) +
        ` {
                chiasmus_id
                reference
                scheme
                title
                verse_id
                line_lengths
                speaker { person_slug name voice }
                page { slug title }
            }`,
    }

  },

  chiasm: (ids) => {
    //{ chiasmus(id:["guid"]) { chiasmus_id reference scheme lines{ line_key line_text highlights label } } }
    return {
      type: "chiasm",
      key: "guid",
      val: ids,
      query: q("chiasmus", "id", ids) +
        `{
                chiasmus_id
                reference
                scheme
                title
                speaker { person_slug name voice }
                lines{
                    line_key
                    line_text
                    highlights
                    label
                }
            }`,
    }
  },
  
  mapstories: (map) => {
    return {
      type: "mapstories",
      key: "map",
      val: map,
      query: 
        `mapstories(map: "${map}"){
          slug
          title
          description
          moves {
              guid
              verse_ids
              seq
              travelers
              duration
              people{
                  slug
                  name
              }
              description
              startPlace{
                  slug
                  lat
                  lng
              }
              endPlace{
                  slug
                  lat
                  lng
              }
          }
        }`,
      }
    },

  commentary: (ids) => {
    return {
      type: "commentary",
      key: "id",
      val: ids,
      query:
        q("commentary", "id", ids) +
        `{
                id
                slug
                title
                text_highlight
                reference
                publication {
                  source_title
                  source_rating
                  source_name
                  source_short
                  source_slug
                  source_id
                  source_url
                  source_year
                  source_publisher
                }
                location {
                  slug
                }
                text
              }`,
    }
  },
  notesForRef: (input) => {
    const { source, verse_id } = Array.isArray(input) ? input[0] : input;
    return {
      type: "notesForRef",
      key: "verse_id",
      val: false,
      query: `notesForRef(source: "${source}", verse_id: ${parseInt(verse_id, 10)}) {
        id title text verse_id source
      }`,
    };
  },
  image: (ids) => {
    return {
      type: "image",
      key: "id",
      val: ids,
      query:
        q("image", "id", ids) +
        `{
                id
                title
                artist
                link
                width 
                height 
                location {
                    slug
                }
            }`,
    }
  },
  lookup: (refs) => {
    return {
      type: "lookup",
      key: "ref",
      val: refs,
      query:
        q("lookup", "ref", refs) +
        `{
            slug
            heading
          }`,
    }
  },
  search: (query) => {
    return {
      type: "search",
      key: "query",
      val: query,
      query:
        q("search", "query", query) +
        `{
            reference
            text
            slug
            page
            section
            narration
            speaker
            voice
          }`,
    }
  },
  searchAll: (query) => {
    return {
      type: "searchAll",
      key: "query",
      val: query,
      query:
        q("searchAll", "query", query) +
        `{
            semantic
            verseTotal
            verses { reference text slug page section narration speaker voice highlight { start end } }
            people { slug title snippet ref score }
            places { slug title snippet ref score }
            matters { slug title snippet ref score }
            commentary { slug title snippet ref score highlight { start end } }
            narration { slug title snippet ref score highlight { start end } }
            pages { slug title snippet ref score }
            events { slug title snippet ref score }
          }`,
    }
  },
  // Rich/topical search: same `searchAll` field + response shape, mode:"rich".
  // type stays "searchAll" so BoMOnlineAPI.structureResults keys the response identically.
  searchAllRich: (query) => {
    if (Array.isArray(query) && query.length === 1) query = query[0];
    return {
      type: "searchAll",
      key: "query",
      val: query,
      query:
        `searchAll (query: ${JSON.stringify(query)}, mode: "rich")` +
        `{
            semantic
            verseTotal
            verses { reference text slug page section narration speaker voice highlight { start end } }
            people { slug title snippet ref score }
            places { slug title snippet ref score }
            matters { slug title snippet ref score }
            commentary { slug title snippet ref score highlight { start end } }
            narration { slug title snippet ref score highlight { start end } }
            pages { slug title snippet ref score }
            events { slug title snippet ref score }
          }`,
    }
  },
  contents: (ids) => {
    return {
      type: "contents",
      key: "slug",
      val: ids,
      query:
        q("division", "slug", ids) +
        `{
                title
                slug
                description
                pages {
                    title
                    slug
                    sections{
                        title
                        slug
                    }
                }
            }`,
    }
  },
  history: (input) => {
    if (Array.isArray(input) && input.length === 1 && input[0] && typeof input[0] === 'object' && !Array.isArray(input[0])) {
      input = input[0];
    }
    const isObject = input && typeof input === 'object' && !Array.isArray(input);
    const slug      = isObject ? input.slug      : (input === true ? null : input);
    const archive   = isObject ? input.archive   : null;
    const principal = isObject ? input.principal : null;

    const argFragments = [];
    if (slug != null && slug !== false) {
      const v = Array.isArray(slug) && slug.length === 1 ? slug[0] : slug;
      argFragments.push(`slug: ${JSON.stringify(v)}`);
    }
    if (archive) {
      argFragments.push(`archive: ${JSON.stringify(archive)}`);
    }
    if (principal) {
      const p = Array.isArray(principal) ? principal : [principal];
      argFragments.push(`principal: ${JSON.stringify(p)}`);
    }
    const args = argFragments.length ? `(${argFragments.join(', ')})` : '';
    const wantsTranscript = !!slug;

    return {
      type: "history",
      key: "slug",
      val: slug,
      query: `history ${args} {
        seq
        id
        slug
        year
        date
        link
        type
        source
        author
        document
        citation
        teaser
        aspect
        pages
        archive
        principal
        event_year
        event_date
        money_quote
        mini_quote
        quote_is_witness_voice
        quote_speaker
        quote_contains_witness_speech
        witness_label
        reporter_label
        narrative
        place
        tradition
        proximity
        attestation
        provenance_chain
        ${wantsTranscript ? 'transcript' : ''}
      }`,
    }
  },
  divisionShell: (ids, token) => {
    return {
      type: "divisionShell",
      key: "slug",
      val: ids,
      query:
        q("division", "slug", ids) +
        `{
                title
                slug
                description
                pages {
                  slug
                  title
                  counts
                }
            }`,
    }
  },
  divisionProgress: (ids, token) => {
    return {
      type: "divisionProgress",
      key: "slug",
      val: ids,
      query:
        q("division", "slug", ids) +
        `{
            title
            slug
            description
            progress(token: "${token}")
            {
                completed
                started
            }
            }`,
    }
  },
  divisionProgressDetails: (ids, token) => {
    return {
      type: "divisionProgressDetails",
      key: "slug",
      val: ids,
      query:
        q("division", "slug", ids) +
        `{
          title
          slug
          description
          progress(token: "${token}") {
            completed
            started
          }
          pages {
            slug
            title
            sections {
              title
              sectionText {
                heading
                link
              }
            }
            progress(token: "${token}") {
              completed
              started
              completed_items
              started_items
              active_items
            }
          }
        }
        `,
    }
  },
  tokenSignIn: (token) => {
    return {
      type: "tokenSignIn",
      key: "token",
      val: token,
      query:
        q("tokensignin", "token", token) +
        `{
          isSuccess
          msg
          social {
            user_id
            nickname
            profile_url
            access_token
          }
          user {
            user
            email
            name
            bookmark
            zip
            finished
            complete
            started
            time
            #sessions #add to db
            progress {
              completed
              started
            }
            networks {
              network
              social_id
            }
            social {
              user_id
              nickname
              profile_url
              access_token
            }
          }
        }`,
    }
  },
  shortLink: (hash) => {
    return {
      type: "shortLink",
      key: "hash",
      val: hash,
      query:
        q("shortlink", "hash", hash) +
        `{
            hash
            string
          }`,
    }
  },
  setShortLink: (string) => {
    return {
      type: "setShortLink",
      key: "string",
      val: string,
      query: `mutation shortlink{shortlink(string:"${string}"){hash}}`,
    }
  },
  imageInFeed: (ids) => {
    return {
      type: "imageInFeed",
      key: "id",
      val: ids,
      query:
        q("image", "id", ids) +
        `{
                id
                title
                artist
                link
                width 
                height 
                location{
                  heading
                  slug
                  imgIds
                  comIds
                  parent_page{
                    title
                  }
                  parent_section{
                    title
                  }
                  narration
                  {
                    description
                  }
                }
            }`,
    }
  },
  commentaryInFeed: (ids) => {
    return {
      type: "commentaryInFeed",
      key: "id",
      val: ids,
      query:
        q("commentary", "id", ids) +
        `{
        id
        title
        text
        publication {
          source_title
          source_name
          source_short
          source_id
        }
        location {
          heading
          slug
          imgIds
          comIds
          parent_page{
            title
          }
          parent_section{
            title
          }
          narration
          {
            description
          }
        }
      }`,
    }
  },
  imageLocations: (ids) => {
    return {
      type: "imageLocations",
      key: "id",
      val: ids,
      query:
        q("image", "id", ids) +
        `{
                location{
                  slug
                }
            }`,
    }
  },
  commentaryLocations: (ids) => {
    return {
      type: "commentaryLocations",
      key: "id",
      val: ids,
      query:
        q("commentary", "id", ids) +
        `{
        location {
          slug
      }
    }`,
    }
  },
  textInFeed: (slugs) => {
    return {
      type: "textInFeed",
      key: "slug",
      val: slugs,
      query:
        q("text", "slug", slugs) +
        `  {
        slug
        heading
        content
        imgIds
        comIds
        parent_page{
          title
        }
        parent_section{
          title
        }
        narration
        {
          description
        }
      }`,
    }
  },
  sectionInFeed: (slugs) => {
    return {
      type: "sectionInFeed",
      key: "slug",
      val: slugs,
      query:
        q("section", "slug", slugs) +
        `  {
        slug
        title
        page{
          title
        }
        rows{
          narration{
            description
          }
          capsulation
          {
            description
          }
        }
      }`,
    }
  },
  fax: (input) => {
    return {
      type: "fax",
      key: "slug",
      val: input,
      query:
        q("fax", "filter", input) +
        `  {   
        slug
        title
        info
        code
        pages
        index
        pgoffset
        pgfirstVerse
        format
        bgcolor
        indexRef
      }`,
    }
  },
  faxIndex: (input) => {
    return {
      type: "fax",
      key: "slug",
      val: input,
      query:
        q("faxIndex", "slug", input) +
        `  {
        slug
        pages
        offset
      }`,
    }
  },
  faxVerseLocations: (verseIds) => {
    const ids = (Array.isArray(verseIds) ? verseIds : [verseIds]).filter((n) => Number.isFinite(Number(n)));
    return {
      type: "faxVerseLocations",
      key: "verse_id",
      val: false,
      // Manual query string: q() unwraps single-element arrays, which would break
      // the [Int!]! list arg.
      query: `faxVerseLocations(verseIds: [${ids.join(",")}]) {
        verse_id
        page { title slug }
        section { title slug }
      }`,
    }
  },
  maplist: () => {
    return {
      type: "maplist",
      key: "slug",
      val: false,
      query:
        q("maps", "id", [null]) +
        `  {   
        slug
        name
        desc
        group
        centerx
        centery
        minzoom
        maxzoom
        zoom
        tiles
      }`,
    }
  },
  map: (slugs) => {
    return {
      type: "map",
      key: "slug",
      val: slugs,
      query:
        q("maps", "slug", slugs) +
        `  {    
        slug
        name
        desc
        centerx
        centery
        minzoom
        maxzoom
        zoom
        tiles
        places {
          slug
          name
          label
          icon
          info
          lng
          lat
          minZoom
          maxZoom
          h
          w
          ax
          ay
        }
      }`,
    }
  },
  timeline: () => {
    return {
      type: "timeline",
      key: "timeline",
      val: false,
      query:
        q("timeline", "id", [null]) +
        `  {    
        text
        {
          slug
        }
        slug
        file
        heading
        date
        html
        x
        y
        w
        h
        o
        z
        p
        label
        grid { row col rowSpan colSpan bg anchor tier dir icon }
      }`,
    }
  },
  about: () => {
    return {
      type: "about",
      key: "about",
      val: false,
      query:
        q("about", "about", [null]) +
        `  {    
        title
        aboutsections {
          heading
          text
        }
      }`,
    }
  },
  labels: () => {
    return {
      type: "labels",
      key: "key",
      val: false,
      query:
        q("labels", "labels", [null]) +
        `  {   
          key
          val
      }`,
    }
  },
  studylog: (tokens) => {
    return {
      type: "studylog",
      key: "token",
      val: tokens,
      query:
        q("studylog", "token", tokens) +
        `  {   
          summary
          {
            first
            duration
            count
            finished
          }
          sessions
          {
              datetime
              timestamp
              duration
              description
              slug
          }
      }`,
    }
  },
  userdailyscores: (tokens) => {
    return {
      type: "userdailyscores",
      key: "token",
      val: tokens,
      query:
        q("userdailyscores", "token", tokens) +
        `  {   
          dates
          progress
      }`,
    }
  },
  userprogress: (token) => {
    return {
      type: "userprogress",
      key: "token",
      val: token,
      query:
        q("userprogress", "token", token) +
        `  {   
            completed
            started
            summary {
              first
              duration
              count
              finished
            }
      }`,
    }
  },
  signin: (input) => {
    input = input.shift();
    return {
      type: "signin",
      key: 0,
      val: input,
      query:
        ` signin(username:"${input.username}",password:"${input.password}",token: "${input.token}") {   
          isSuccess
          msg
          social {
            user_id
            nickname
            profile_url
            access_token
          }
          user {
            user
            progress {
              completed
              started
            }
            social {
              user_id
              nickname
              profile_url
              access_token
            }
          }
      }`,
    }
  },
  signout: (input) => {
    input = input.shift();
    return {
      type: "signout",
      key: 0,
      val: input,
      query: `mutation signout{ signout( token: "${input.token}" ) } `,
    }
  },
  requestPasswordReset: (input) => {
    input = input.shift();
    return {
      type: "requestPasswordReset",
      key: 0,
      val: input,
      query: `mutation { requestPasswordReset(email: ${JSON.stringify(input.email || "")}) }`,
    }
  },
  emailPreferences: () => ({
    type: "emailPreferences",
    key: "category",
    query: `emailPreferences { category enabled }`,
  }),
  updateEmailPreference: (input) => {
    input = input.shift();
    return {
      type: "updateEmailPreference",
      key: "category",
      val: [input.category],
      query: `mutation { updateEmailPreference(category: ${JSON.stringify(input.category)}, enabled: ${!!input.enabled}) { category enabled } }`,
    }
  },
  // Study-group "started studying" alerts (spec 2026-11-30 §5.4-5.5). Auth required.
  studyAlertPreferences: () => ({
    type: "studyAlertPreferences",
    key: 0,
    query: `studyAlertPreferences { share receive mutedGroups prompted groups { channelUrl name muted } }`,
  }),
  setStudyAlertPreferences: (input) => {
    input = input.shift() || {};
    const args = [];
    for (const k of ["share", "receive", "muted", "prompted"]) {
      if (typeof input[k] === "boolean") args.push(`${k}: ${input[k]}`);
    }
    if (input.channelUrl) args.push(`channelUrl: ${JSON.stringify(String(input.channelUrl))}`);
    return {
      type: "setStudyAlertPreferences",
      key: 0,
      query: `mutation { setStudyAlertPreferences(${args.join(", ")}) { share receive mutedGroups prompted groups { channelUrl name muted } } }`,
    }
  },
  requestAccountRecovery: (input) => {
    input = input.shift();
    return {
      type: "requestAccountRecovery",
      key: 0,
      val: input,
      query: `mutation { requestAccountRecovery(email: ${JSON.stringify(input.email || "")}) }`,
    }
  },
  resetPassword: (input) => {
    input = input.shift();
    return {
      type: "resetPassword",
      key: 0,
      val: input,
      query: `mutation { resetPassword(token: ${JSON.stringify(input.token || "")}, password: ${JSON.stringify(input.password || "")}) { isSuccess msg } }`,
    }
  },
  signup: (input) => {
    input = input.shift();
    return {
      type: "signup",
      key: 0,
      val: input,
      query: `mutation {` +
      `        signup(` +
      `          token: "${input.token}"` +
      `          username: "${input.username}"` +
      `          password: "${input.password}"` +
      `          name: "${input.name}"` +
      `          email: "${input.email}"` +
      `          zip: "${input.zip}"` +
      `        ) {` +
      `          isSuccess` +
      `          msg` +
    `            social {` +
    `              user_id` +
    `              nickname` +
    `              profile_url` +
    `              access_token` +
    `            }` +
      `          user {` +
      `            user` +
      `            name` +
      `            email` +
      `            zip` +
      `            progress {` +
      `              completed` +
      `              started` +
      `            }` +
      `          }` +
      `        }` +
      `      }
      `,
    }
  },
  log: (input) => {
    input = input.shift();
    return {
      type: "log",
      key: 0,
      val: input,
      query: `mutation {` +
      `        log(` +
      `          token: "${input.token}"` +
      `          key: "${input.key}"` +
      `          val: "${input.val}"` +
      `        ) {` +
      `          logged` +
      `          progress {` +
      `              completed` +
      `              started` +
      `          }` +
      `        }` +
      `      }
      `,
    }
  },
  editProfile: (input) => {
    input = input.shift();
    return {
      type: "editProfile",
      key: 0,
      val: input,
      query: `mutation {` +
      `        editProfile(` +
      `          token: "${input.token}"` +
      `          name: "${input.name}"` +
      `          email: "${input.email}"` +
      `          zip: "${input.zip}"` +
      `        ) {` +
      `          user` +
      `          name` +
      `          email` +
      `          zip` +
      `        }` +
      `      }
      `,
    }
  },
  uploadProfileImage: (input) => {
    input = input.shift();
    return {
      type: "uploadProfileImage",
      key: 0,
      val: input,
      query: `mutation {` +
      `        uploadProfileImage(` +
      `          token: "${input.token}"` +
      `          imageData: "${input.imageData}"` +
      `        )` +
      `      }
      `,
    }
  },
  changePassword: (input) => {
    input = input.shift();
    return {
      type: "changePassword",
      key: 0,
      val: input,
      query: `mutation {` +
      `        changePassword(` +
      `          token: "${input.token}"` +
      `          password: "${input.password}"` +
      `        )  ` +
      `      }
      `,
    }
  },
  publications: () => {
    return {
      type: "publications",
      key: 0,
      val: false,
      query: `publications {
            source_id
            source_rating
            source_title
            source_name
            source_short
            source_slug
            source_url
            source_publisher
            source_description
            source_year
        } `,
    }
  },
  mybookmark: (token) => {
    return {
      type: "mybookmark",
      key: "token",
      val: token,
      query: q("mybookmark", "token", token) + `{ slug pageSlug pagetitle heading latest }`,
    }
  },
  pageprogress: (input) => {
    input = input.shift();
    return {
      type: "pageprogress",
      key: 0,
      val: input,
      query:
        ` pageprogress(token:"${input.token}",slug: ${JSON.stringify(input.slug)}) {   
          count
          completed_items
          started_items
          active_items
          completed
          started
      }`,
    }
  },
  pageinfoprogress: (input) => {
    input = input.shift();
    return {
      type: "pageinfoprogress",
      key: 0,
      val: input,
      query:
        ` page(slug: ${JSON.stringify(input.slug)}) {
          title
          slug
          sections {
            title
            sectionText {
              heading
              link
            }
          }
          progress(token: "${input.token}") {
            count
            completed
            started
            completed_items
            started_items
          }
        }`,
    }
  },
  loadGroupsFromHash: (input) => {
    return {
      type: "loadGroupsFromHash",
      key: "hash",
      val: input,
      query:
         q("loadGroupsFromHash", "hash", input) +
        ` {
          channel_url
          name
          member_count
          cover_url
          custom_type
          data
          messages
          {
              message_id
              created_at
              custom_type
              message
              data
              user {
                user_id
                nickname
                profile_url
                metadata {
                  summary
                  bookmark
                }
              }
          }
          members
          {
              user_id
              is_active
              joined_ts
              state
              role
              is_online
              require_auth_for_profile_image
              last_seen_at
              nickname
              profile_url
              metadata {
                summary
                bookmark
              }
            }
      }`,
    }
  },
  joinGroup: (input) => {

    input = input.shift();
    return {
      type: "joinGroup",
      key: 0,
      val: input,
      query: `mutation {` +
      `        joinGroup(` +
      `          token: "${input.userToken}"` +
      `          hash:  "${input.hash}"` +
      `        ) {` +
      `          isSuccess` +
      `          msg` +
      `          channel` +
      `          user` +
      `        }` +
      `      }
      `,
    }
  },
  joinOpenGroup: (input) => {

    input = input.shift();
    return {
      type: "joinOpenGroup",
      key: 0,
      val: input,
      query: `mutation {` +
      `        joinOpenGroup(` +
      `          token: "${input.userToken}"` +
      `          url:  "${input.url}"` +
      `        ) {` +
      `          isSuccess` +
      `          msg` +
      `          channel` +
      `          user` +
      `        }` +
      `      }
      `,
    }
  },
  requestToJoinGroup: (input) => {

    input = input.shift();
    return {
      type: "requestToJoinGroup",
      key: 0,
      val: input,
      query: `mutation {` +
      `        requestToJoinGroup(` +
      `          token: "${input.userToken}"` +
      `          url:  "${input.url}"` +
      `        ) {` +
      `          isSuccess` +
      `          msg` +
      `          channel` +
      `          user` +
      `        }` +
      `      }
      `,
    }
  },
  withdrawRequest: (input) => {

    input = input.shift();
    return {
      type: "withdrawRequest",
      key: 0,
      val: input,
      query: `mutation {` +
      `        withdrawRequest(` +
      `          token: "${input.userToken}"` +
      `          url:  "${input.url}"` +
      `        ) {` +
      `          isSuccess` +
      `          msg` +
      `          channel` +
      `          user` +
      `        }` +
      `      }
      `,
    }
  },
  socialsignin: (input) => {
    input = input.shift();
    return {
      type: "socialsignin",
      key: 0,
      val: input,  
      query:
      ` socialsignin(network:"${input.network}", token:"${input.token}", social_token: "${input.social_token}") 
        {
          isSuccess
          msg
          profile_url
          social {
            user_id
            nickname
            profile_url
            access_token
          }
          user {
            user
            email
            name
            bookmark
            zip
            finished
            complete
            started
            time
            progress {
              completed
              started
            }
            networks {
              network
              social_id
            }
            social {
              user_id
              nickname
              profile_url
              access_token
            }
          }
        }`,
    }
  },
  markdown: (ids) => {
    return {
      type: "markdown",
      key: "slug",
      val: ids,
      query:
        q("markdown", "slug", ids) +
        `{
            slug
            markdown
         } `,
    }
  },

  readingplan: (input) => {
    input = input.shift();
    return {
      type: "readingplan",
      key: "token",
      val: false,
      query:
        `readingplan(token:"${input.token || ""}"` +
        (input.slug ? `, slug:"${input.slug}"` : ``) + `) {
        guid
        slug
        title
        startdate
        duedate
        progress
        status
        config
        current
        segments {
          guid
          period
          ref
          title
          duedate
          progress
          start
          end
        }
      }`,
    }
  },

  readingplanprograms: () => ({
    type: "readingplanprograms",
    key: "slug",
    val: false,
    query: `readingplanprograms { slug title description config scopeLabel durationLabel }`,
  }),
  readingplanpreview: (input) => {
    input = input.shift();
    return {
      type: "readingplanpreview",
      key: 0,
      val: input,
      query:
        `readingplanpreview(config:${JSON.stringify(input.config)}` +
        (input.startdate ? `, startdate:"${input.startdate}"` : ``) + `) {
        parts
        enddate
        warnings { code detail }
        segments { period ref duedate blocks }
      }`,
    }
  },
  startReadingPlan: (input) => {
    input = input.shift();
    return {
      type: "startReadingPlan",
      key: 0,
      val: input,
      query: `mutation {
        startReadingPlan(
          token:"${input.token}"
          input: {
            ${input.programSlug ? `programSlug:"${input.programSlug}"` : ``}
            ${input.title ? `title:${JSON.stringify(input.title)}` : ``}
            ${input.config ? `config:${JSON.stringify(input.config)}` : ``}
            ${input.startdate ? `startdate:"${input.startdate}"` : ``}
            ${input.credit ? `credit:"${input.credit}"` : ``}
          }
        ) { isSuccess msg plan { slug } }
      }`,
    }
  },
  endReadingPlan: (input) => {
    input = input.shift();
    return {
      type: "endReadingPlan",
      key: 0,
      val: input,
      query: `mutation {
        endReadingPlan(token:"${input.token}", action:${input.action}) { isSuccess msg }
      }`,
    }
  },

  readingplansegment: (input) => {
    input = input.shift();
    return {
      type: "readingplansegment",
      key: "token",
      val: false,
      query: `readingplansegment(guid: "${input.guid}", token:"${input.token}") {
        period
        ref
        title
        url
        duedate
        progress
        sections {
          title
          slug
          sectionText {
            heading
            slug
            status
          }
        }
      }`
    }},
    

  leaderboard: (input) => {
    input = input.shift();
    return {
      type: "leaderboard",
      key: "token",
      val: false,
      query:  `leaderboard(token:"${input.token}")`  +
        `  {
            recentFinishers{
                nickname
                picture
                finished
                lastseen
                laststudied
                bookmark
                isBot
            }
            currentProgress{
                nickname
                picture
                progress
                finished
                lastseen
                laststudied
                bookmark
                isBot
            }
      }`,
    }
  },




  homegroups: (input) => {
    input = input.shift();
    return {
      type: "homegroups",
      key: "token",
      val: false,
      query:  `homegroups(token:"${input.token}" `+((input.grouping) ? `, grouping: "${input.grouping}" )` : ')')  +
        `  {
          url
          name
          description
          grouping
          privacy
          picture
          latest {
            id
            timestamp
            msg
            user {
              user_id
              nickname
              picture
              progress
              finished
              lastseen
              laststudied
              bookmark
              public
              isBot
            }
          }
          requests
          members {
            user_id
            nickname
            picture
            progress
            finished
            lastseen
            laststudied
            bookmark
            public
            isBot
          }
        }`,
    }
  },

  homesampler: (input) => {
    input = input.shift() || {};
    const seed = parseInt(input.seed, 10);
    const seedArg = seed > 0 ? `(seed: ${seed})` : "";
    return {
      type: "homesampler",
      key: "token",
      val: false,
      query: `homesampler${seedArg} {
        seed
        people { slug guid name title unit identification date description index { ref slug text } }
        places { slug name info description index { ref slug text } }
        mattersNarrative { slug name subtitle nrefs era_culture index { ref slug text } }
        mattersMaterial { slug name subtitle nrefs era_culture index { ref slug text } }
        mattersConcept { slug name subtitle description nrefs xrels { rel dst_type dst_slug dst_name note } index { ref slug text } }
        mattersNarrativeCount
        mattersMaterialCount
        mattersConceptCount
        peopleCount
        placesCount
        fax { slug title pages info format }
        faxPages { page imageFile ref }
        faxMore { slug title pages }
        art { id title artist width height ref }
        witnesses { slug witnessSlug principal moneyQuote speaker isWitnessVoice source }
        commentaries { id title text preview reference publication { source_id source_title source_name source_slug } }
        contents { slug title description pages { title slug sections { title slug } } }
        section { title slug page { title slug } rows { guid narration { guid description text { slug heading imgIds status(token:"${input.token || ""}") } } } }
        sectionNext { title slug rows { guid narration { guid description text { slug heading status(token:"${input.token || ""}") } } } }
        history { id slug year date source archive author document teaser citation aspect money_quote mini_quote quote_speaker quote_is_witness_voice }
        translation { id slug year date source archive author document teaser citation aspect money_quote mini_quote quote_speaker quote_is_witness_voice }
        josephSmith { id slug year date source archive author document teaser citation aspect money_quote mini_quote quote_speaker quote_is_witness_voice }
        text { slug heading content imgIds parent_page { title } parent_section { title } narration { description } }
        notes { id title text reference publication { source_name source_id } }
        faxVerse { version title format page verseId ref selector editions { version title page imageFile cropAspect } }
        mapstory { slug title description moves { seq start end startName endName travelers people { slug name } description duration ref startLat startLng endLat endLng } }
      }`,
    }
  },

  queuestatus: (input) => {
    input = input.shift();
    let itemQuery = input.items ? JSON.stringify(input.items, null, 2).replace(/\"([^(\")"]+)\":/g,"$1:") : null;
    return {
      type: "queuestatus",
      key: "token",
      val: false,
      query:  `queue(token:"${input.token}" `+((input.items) ? `, items: ${itemQuery} )` : ')')  +
        `  {
          slug
          status(token:"${input.token}")
      }`,
    }
  },

  queue: (input) => {
    input = input.shift();
    let itemQuery = input.items ? JSON.stringify(input.items, null, 2).replace(/\"([^(\")"]+)\":/g,"$1:") : null;
    return {
      type: "queue",
      key: "token",
      val: false,
      query:  `queue(token:"${input.token}" `+((input.items) ? `, items: ${itemQuery} )` : ')')  +
        `  {
          status(token:"${input.token}")
          content
          parent_page{
            title
          }
          parent_section{
            title
            ambient
          }
          narration{
            description
          }
          heading
          slug
          duration
          people{
            slug
            name
            title
          }
          places{
            slug
            name
            info
          }
          imgs{
            id
            title
          }
          coms{
            id
            title
            preview
          }
					next{
              slug
              text
              nextclass
              page
              section
              narration
					}
        }`
      }


  },

  homefeed: (input) => {
    input = input.shift();
    return {
      type: "homefeed",
      key: "token",
      val: false,
      query:
      `homefeed(token:"${input.token}" `+((input.channel) ? `, channel: "${input.channel}"` : '')+((input.message) ? `, message: "${input.message}"` : '')+((input.unlisted) ? `, unlisted: true` : '')+` ) `+
        `{    groups {
          url
          name
          privacy
          description
          grouping
          picture
          requests
          membership_policy
          root_post_policy
          reply_policy
          reaction_policy
          members{
              user_id
              nickname
              picture
              progress
              finished
              lastseen
              laststudied
              bookmark
              public
              isBot
          }
        }
        feed {
          channel_url
          id
          timestamp
          msg
          participant_role
          user {
            user_id
            nickname
            picture
            progress
            finished
            lastseen
            laststudied
            bookmark
            public
            isBot
          }
          mentioned_users {
            user_id
            nickname
            picture
            progress
            finished
            lastseen
            laststudied
            bookmark
            public
            isBot
          }
          likes
          replycount
          repliers {
            user_id
            nickname
            picture
            progress
            finished
            lastseen
            laststudied
            bookmark
            public
            isBot
          }
          link {
            key
            val
            lang
          }
          highlights
        }}`,
    }
  },  

  botlist: (channel) => {
    channel = Array.isArray(channel) ? channel[0] : channel;
    return {
      type: "botlist",
      key: "botlist",
      val: false,
      query:
        ` botlist${channel ? `(channel: "${channel}")` : ''} {
              name
              description
              picture
              id
              enabled
          }
        `,
    }
  },

  publicBotProfile: (input) => {
    input = input.shift();
    return {
      type: "publicBotProfile",
      key: "userId",
      val: false,
      query: `publicBotProfile(userId:"${input.userId}") {
        user_id nickname picture isBot tags birth_year death_year life_sketch
        activity { id channel_url channel_name message parent_message_id timestamp }
      }`,
    };
  },
  addBot: (input) => {
    input = input.shift();
    return {
      type: "addBot",
      key: "token",
      val: false,
      query: `mutation {addBot(token:"${input.token}" , channel: "${input.channel}", bot:"${input.bot}")}`,
    }
  },
  removeBot: (input) => {
    input = input.shift();
    return {
      type: "removeBot",
      key: "token",
      val: false,
      query: `mutation {removeBot(token:"${input.token}" , channel: "${input.channel}", bot:"${input.bot}")}`,
    }

  },

  homethread: (input) => {
    input = input.shift();
    return {
      type: "homethread",
      key: "token",
      val: false,
      query:
      `homethread(token:"${input.token}" , channel: "${input.channel}", message : "${input.message}" ) `+
        `{
          channel_url
          id
          timestamp
          msg
          participant_role
          user {
            user_id
            nickname
            picture
            progress
            finished
            lastseen
            laststudied
            bookmark
            public
            isBot
          }
          mentioned_users {
            user_id
            nickname
            picture
            progress
            finished
            lastseen
            laststudied
            bookmark
            public
            isBot
          }
          likes 
          highlights
        
      }`,
    }
  },
  requestedUsers: (input) => {
    input = input.shift();
    return {
      type: "requestedUsers",
      key: "token",
      val: false,
      query:
      `requestedUsers(token:"${input.token}" , channel: "${input.channel}" ) `+
        `{
          user_id
          nickname
          picture
          progress
          finished
          lastseen
          laststudied
          bookmark
          public
          isBot
      }`,
    }
  },
  processRequest: (input) => {
    input = input.shift();
    return {
      type: "processRequest",
      key: "token",
      val: false,
      query:
      `mutation {processRequest(token:"${input.token}" , channel: "${input.channel}" ,user_id:"${input.user_id}" , grant: ${input.grant} ) }`,
    }
  },
  sourceUsage: (input) => {
    input = input.shift();
    return {
      type: "sourceUsage",
      key: "source",
      val: null,
      query:
      `sourceUsage(token:"${input.token}" , source: "${input.source}" ) `
      }
  },

  // Dynamic passagenotes queries for batch requests (passagenotes_0, passagenotes_1, etc.)
  ...Array.from({ length: 20 }, (_, i) => ({
    [`passagenotes_${i}`]: (verse_ids) => {
      return {
        type: `passagenotes_${i}`,
        key: "verse_ids",
        val: verse_ids,
        query: q(`passagenotes_${i}: passagenotes`, "verse_ids", verse_ids) +
          `{
                  commentary {
                      id
                      title
                      preview
                      reference
                  }
                  people {
                      name
                      slug
                      title
                  }
                  places {
                      name
                      info
                      slug
                  }
                  matters {
                      slug
                      name
                      subtitle
                      category
                  }
                  images {
                      title
                      file
                      artist
                  }
                  chiasmus {
                      chiasmus_id
                      title
                      reference
                      scheme
                  }
                  refs {
                      verse_id
                      ref
                      type
                      significant
                  }
                  xrels {
                      rel
                      src_type
                      src_slug
                      src_name
                      dst_type
                      dst_slug
                      dst_name
                      note
                      verse_id
                  }
              }`,
      }
    }
  })).reduce((acc, obj) => ({ ...acc, ...obj }), {}),
}
/*
mutation{
  joinGroup(hash: "bbDoxLUga", token: "2abb97d6f314acaddca76804b3680602") {
    isSuccess
    msg
    group {
      name
    }
    user {
      nickname
    }
  }
}
*/


function q(type, key, vals) {
  if (vals.length === 1) vals = vals[0]
  return `${type} ` + (vals ? `(${key}: ` + JSON.stringify(vals) + ")" : "")
}

export function prepareQueries(input, token) {
  let queryStrings = []
  for (let key in input) {
    let val = normalizeVal(input[key])
    if (typeof queries[key] !== "function") continue
    if (queries[key].length === 0) queryStrings.push(queries[key]())
    if (queries[key].length === 1) queryStrings.push(queries[key](val))
    if (queries[key].length === 2) queryStrings.push(queries[key](val, token))
  }
  return queryStrings
}
