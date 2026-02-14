(function(){

  // ══════════════════════════════════════════════════════════════  
  // EXPLORE CHARTS
  // ══════════════════════════════════════════════════════════════

  // ── Country code mapping ──────────────────────────────────────
  var COUNTRY_NAMES = {
    usa:'United States',gbr:'United Kingdom',can:'Canada',aus:'Australia',deu:'Germany',
    fra:'France',jpn:'Japan',bra:'Brazil',ind:'India',nld:'Netherlands',ita:'Italy',
    esp:'Spain',mex:'Mexico',kor:'South Korea',idn:'Indonesia',tur:'Turkey',phl:'Philippines',
    tha:'Thailand',vnm:'Vietnam',pol:'Poland',arg:'Argentina',col:'Colombia',zaf:'South Africa',
    chn:'China',twn:'Taiwan',hkg:'Hong Kong',sgp:'Singapore',mys:'Malaysia',swe:'Sweden',
    nor:'Norway',dnk:'Denmark',fin:'Finland',bel:'Belgium',aut:'Austria',che:'Switzerland',
    irl:'Ireland',prt:'Portugal',cze:'Czechia',rou:'Romania',hun:'Hungary',grc:'Greece',
    isr:'Israel',are:'United Arab Emirates',sau:'Saudi Arabia',egy:'Egypt',nga:'Nigeria',
    ken:'Kenya',pak:'Pakistan',bgd:'Bangladesh',lka:'Sri Lanka',nzl:'New Zealand',
    chl:'Chile',per:'Peru',ukr:'Ukraine',rus:'Russia',bgr:'Bulgaria',hrv:'Croatia',
    srb:'Serbia',svk:'Slovakia',svn:'Slovenia',ltu:'Lithuania',lva:'Latvia',est:'Estonia'
  };

  function countryName(code) {
    if (!code) return 'Unknown';
    var lower = code.toLowerCase();
    return COUNTRY_NAMES[lower] || code.toUpperCase();
  }

  window.forceRerenderExploreCharts = function() {
    window.__exploreLoaded = false;
    window.__lastExploreDataHash = null;
    renderExploreCharts();
    window.__exploreLoaded = true;
  };

  window.filterExplore = function(severity, btn) {
    document.querySelectorAll('.explore-filter-bar .filter-btn[data-type="severity"]').forEach(function(b) { b.classList.remove('active'); });
    btn.classList.add('active');
    applyExploreFilters();
  };

  var activeStatusFilter = 'all';

  window.filterExploreStatus = function(status, btn) {
})();