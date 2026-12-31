#engine v8

#feature-id    BroadbandStarless : JPS > BroadbandStarless
#feature-info  Builds a linear starless RGB image and a linear star image from three \
   R, G and B masters: ChannelCombination, ImageSolver, \
   SpectrophotometricFluxCalibration, MultiscaleGradientCorrection (MARS), automatic \
   background preview, BackgroundNeutralization, BlurXTerminator (correct only), \
   SpectrophotometricColorCalibration, BlurXTerminator, \
   StarXTerminator and optional NoiseXTerminator, then an optional auto STF. \
   Masters already drizzle 2x are recognized. Optional second gradient pass. \
   An optional L master gets its own linear line (the same gradient correction, BlurXTerminator, \
   StarXTerminator, NoiseXTerminator) and gives a separate starless L image. \
   The main settings of each tool are reachable in advanced mode and the source \
   images are left untouched. Interface in English or French.

/*
 * BroadbandStarless.js  v1.7.0
 * Copyright (c) 2026 Jacques Pouyaud.
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Free software under the GNU General Public License, version 3 or (at your
 * option) any later version, WITHOUT ANY WARRANTY; see LICENSE.
 * Code written by Claude (Anthropic),
 * under the direction of Jacques Pouyaud.
 * https://github.com/jps-34/BroadbandStarless
 *
 * v1.7.0: drizzle 2x masters, star width check, optional second gradient pass.
 * v1.6.0: warns when the background square is too large for the field.
 * v1.5.0: gradient correction with MultiscaleGradientCorrection and the MARS database;
 *   signed with the CPD identity jps-34; PixInsight 1.9.6 or later.
 * v1.4.1: ImageSolver uses a local spectrophotometric Gaia database before going online.
 * v1.4.0: several background squares.
 * v1.3.0: clean image edges after NoiseXTerminator.
 * v1.2.0: Pipeline in two columns, RGB and L, each L step with its own checkbox.
 * v1.1.0: optional L master with its own linear line (starless L image).
 * v1.0.5: the scrolled settings area takes the dialog background (it was dark).
 * v1.0.4: Return in an edit box runs no button.
 * v1.0.3: deprecated names replaced. No change to the behaviour.
 * v1.0.2: menu entry moved to Script > JPS (was Script > Utilities).
 * v1.0.0: first release.
 * ----------------------------------------------------------------------------
 * On a new RGB image built from the selected R, G and B views: ChannelCombination,
 * ImageSolver, SpectrophotometricFluxCalibration, MultiscaleGradientCorrection,
 * background preview, BackgroundNeutralization, BlurXTerminator (Correct Only),
 * SpectrophotometricColorCalibration, BlurXTerminator, StarXTerminator, optional
 * NoiseXTerminator, optional auto STF. Optional L line, on a copy of the L master.
 * Each tool is instantiated and executed on its own (no ProcessContainer), with
 * per-step timing and abort between steps.
 *
 * Requirements: PixInsight 1.9.6 or later, up to date, a version of the
 * MultiscaleGradientCorrection process with automatic scale factors and edge
 * correction, a MARS database configured in that process, a local Gaia
 * spectrophotometric database (DR4/SP or DR3/SP), and the RC Astro
 * BlurXTerminator, StarXTerminator and NoiseXTerminator processes.
 */

// Plate solving engine of PixInsight (no dialog). This library is signed on its
// own, so its updates do not invalidate the signature of this script. It expects
// the SETTINGS_MODULE and TITLE macros.
#define SETTINGS_MODULE "BroadbandStarless"
#define TITLE "BroadbandStarless"
#include <pjsr/astrometry/ImageSolverEngine.js>
#include <pjsr/UndoFlag.jsh>

var SCRIPT_TITLE = "BroadbandStarless";
var SCRIPT_VERSION = "1.7.0";
var LANG_KEY = "BroadbandStarless/language";
var SETTINGS_KEY = "BroadbandStarless/settings";
var LANG = "en";

// ============================================================================
// Language
// ============================================================================

function detectLanguage()
{
   try
   {
      var saved = Settings.read( LANG_KEY, DataType.String );
      if ( saved == "fr" || saved == "en" )
         return saved;
   }
   catch ( e ) {}
   var names = [ "LANGUAGE", "LC_ALL", "LC_MESSAGES", "LANG" ];
   for ( var i = 0; i < names.length; ++i )
   {
      try
      {
         var v = "";
         if ( typeof System !== "undefined" && System.getEnvironmentVariable )
            v = System.getEnvironmentVariable( names[i] );
         else if ( typeof getEnvironmentVariable === "function" )
            v = getEnvironmentVariable( names[i] );
         if ( v && v.length > 0 && v != "C" && v != "POSIX" )
            return v.toLowerCase().indexOf( "fr" ) == 0 ? "fr" : "en";
      }
      catch ( e ) {}
   }
   try
   {
      var loc = Intl.DateTimeFormat().resolvedOptions().locale;
      if ( loc && loc.toLowerCase().indexOf( "fr" ) == 0 )
         return "fr";
   }
   catch ( e ) {}
   return "en";
}

function saveLanguage( lang )
{
   try { Settings.write( LANG_KEY, DataType.String, lang ); } catch ( e ) {}
}

function L( fr, en )
{
   return LANG == "fr" ? fr : en;
}

// ============================================================================
// Channels and settings
// ============================================================================

// Input slots. 'pattern' is used to preselect a matching view.
var CHANNELS = [
   { key: "R", idKey: "rId", pattern: /(^|_)R(_|$)/i },
   { key: "G", idKey: "gId", pattern: /(^|_)G(_|$)/i },
   { key: "B", idKey: "bId", pattern: /(^|_)B(_|$)/i }
];

// Optional luminance master: not part of the RGB combination, processed on its own.
var L_CHANNEL = { key: "L", idKey: "lId", pattern: /(^|_)L(_|$)/i };

var DEFAULTS = {
   // inputs and outputs
   rId: "", gId: "", bId: "",
   lId: "",                   // optional L master ("" = no L line)
   outStarless: "StarlessRGB",
   outStars: "StarsLinear",
   outStarlessL: "StarlessL",
   advanced: false,
   // SpectrophotometricFluxCalibration + MultiscaleGradientCorrection
   mgcEnabled: true,
   mgcScale: 1024,            // Gradient scale, one of MGC_SCALES
   mgcSeparation: 3,
   mgcSmoothness: 1.0,
   mgcEdgeCorrection: true,
   mgcEdgeAggressiveness: 2,
   mgcShowModel: false,
   gradSecondPass: false,     // GradientCorrection after MultiscaleGradientCorrection
   spfcFilterL: "",           // filter of the L master for the flux calibration ("" = process default)
   // background preview + BackgroundNeutralization
   bgEnabled: true,
   bgSource: "auto",          // "auto" | "preview"
   bgPreviewId: "",           // full id of an existing preview (bgSource == "preview")
   bgName: "Background",
   bgSize: 100,
   bgMargin: 2.0,
   bgWeight: 1.0,
   bgCount: 4,                // number of separate background squares (previews); the best one is the reference
   bgCheckSize: true,         // look for a darker sky in a smaller square, and ask
   bgFromL: true,             // with an L master: search the squares on the starless L at the end of its line, L line first
   bnLow: 0.0,
   bnAutoHigh: true,          // Upper limit = max over channels of (median + bnSigmas x 1.4826 MAD) on the preview
   bnSigmas: 3.0,
   bnHigh: 0.1,
   bnMode: "TargetBackground",  // TargetBackground | Rescale | RescaleAsNeeded | Truncate
   bnAutoTarget: true,          // TargetBackground mode: target = median of the preview before neutralization
   bnTarget: 0.001,             // manual target, TargetBackground mode only
   // BlurXTerminator, correct only pass
   bxt1Enabled: true,
   // ImageSolver
   solveEnabled: true,
   solveForce: true,
   solveDistortion: true,
   // SpectrophotometricColorCalibration
   spccEnabled: true,
   spccIcon: "",
   spccFilterR: "",           // filter / sensor names from the PixInsight filter database ("" = icon or default)
   spccFilterG: "",
   spccFilterB: "",
   spccQE: "",
   spccNeutralize: true,
   spccUseROI: true,
   spccGraphs: false,
   // BlurXTerminator, sharpening pass
   bxtEnabled: true,
   bxtSharpenStars: 0.30,
   bxtAdjustStarHalos: -0.30,
   bxtAutoPSF: true,
   bxtPSFDiameter: 0.0,
   bxtSharpenNonstellar: 0.50,
   // StarXTerminator
   sxtEnabled: true,
   sxtUnscreen: false,
   drizzleReduce: true,       // drizzle 2x masters: stars removed at 2x, results at 1x
   // NoiseXTerminator
   nxtEnabled: false,
   // L line: one checkbox per step (settings shared with the RGB line)
   mgcLEnabled: true,
   bxtLEnabled: true,
   sxtLEnabled: true,
   nxtLEnabled: true,
   nxtColorSep: true,
   nxtFreqSep: true,
   nxtDenoise: 0.85,
   nxtDetail: 0.15,
   nxtIterations: 5,
   nxtDenoiseIntensity: 0.90,
   nxtDenoiseColor: 0.90,
   nxtDenoiseHF: 0.80,
   nxtDenoiseLF: 0.90,
   nxtDenoiseIntensityHF: 0.80,
   nxtDenoiseIntensityLF: 0.90,
   nxtDenoiseColorHF: 0.90,
   nxtDenoiseColorLF: 0.90,
   nxtFrequencyScale: 5.0,
   // Auto STF on the results (display only, pixels unchanged)
   autoSTF: true,
   stfShadowsClipping: -2.80,
   stfTargetBackground: 0.25
};

// Values of Gradient scale offered by the dialog, in pixels.
var MGC_SCALES = [ 256, 384, 512, 768, 1024, 1536, 2048, 3072, 4096, 6144, 8192 ];

var TP = {};

function resetTP( keepViews )
{
   var keep = {};
   if ( keepViews )
      for ( var i = 0; i < CHANNELS.length; ++i )
         keep[CHANNELS[i].idKey] = TP[CHANNELS[i].idKey];
   if ( keepViews )
      keep[L_CHANNEL.idKey] = TP[L_CHANNEL.idKey];
   for ( var key in DEFAULTS )
      TP[key] = DEFAULTS[key];
   for ( var k in keep )
      TP[k] = keep[k];
}

function saveSettings()
{
   try { Settings.write( SETTINGS_KEY, DataType.String, JSON.stringify( TP ) ); } catch ( e ) {}
}

function loadSettings()
{
   try
   {
      var s = Settings.read( SETTINGS_KEY, DataType.String );
      if ( s != null && s.length > 0 )
      {
         var o = JSON.parse( s );
         for ( var key in DEFAULTS )
            if ( o[key] !== undefined && typeof o[key] == typeof DEFAULTS[key] )
               TP[key] = o[key];
         // Settings saved by 1.4 or earlier: a gradient step switched off stays off.
         if ( o.mgcEnabled === undefined && o.gxEnabled === false )
            TP.mgcEnabled = false;
         if ( o.mgcLEnabled === undefined && o.gxLEnabled === false )
            TP.mgcLEnabled = false;
      }
   }
   catch ( e ) {}
}

// Process icon support: every setting is stored as a script parameter.
function saveParameters()
{
   Parameters.clear();
   for ( var key in DEFAULTS )
   {
      var t = typeof DEFAULTS[key];
      if ( t == "string" || t == "boolean" || t == "number" )
         Parameters.set( key, TP[key] );
   }
}

function loadParameters()
{
   for ( var key in DEFAULTS )
   {
      if ( !Parameters.has( key ) )
         continue;
      var t = typeof DEFAULTS[key];
      if ( t == "string" )
         TP[key] = Parameters.getString( key );
      else if ( t == "boolean" )
         TP[key] = Parameters.getBoolean( key );
      else
         TP[key] = Parameters.getReal( key );
   }
   // Process icons saved by 1.4 or earlier.
   if ( !Parameters.has( "mgcEnabled" ) && Parameters.has( "gxEnabled" ) )
      TP.mgcEnabled = Parameters.getBoolean( "gxEnabled" );
   if ( !Parameters.has( "mgcLEnabled" ) && Parameters.has( "gxLEnabled" ) )
      TP.mgcLEnabled = Parameters.getBoolean( "gxLEnabled" );
}

// ============================================================================
// Helpers
// ============================================================================

function bbLog( s )
{
   console.writeln( s );
   console.flush();
}

function bbErrText( e )
{
   return ( e && e.message ) ? e.message : String( e );
}

function findView( id )
{
   if ( id == null || id.length == 0 )
      return null;
   var v = View.viewById( id );
   return ( v == null || v.isNull ) ? null : v;
}

function uniqueId( base )
{
   if ( findView( base ) == null )
      return base;
   var n = 1;
   while ( findView( base + "_" + n ) != null )
      ++n;
   return base + "_" + n;
}

function validId( name )
{
   return /^[A-Za-z_][A-Za-z0-9_]*$/.test( name );
}

function windowIdSet()
{
   var set = {};
   var ws = ImageWindow.windows;
   for ( var i = 0; i < ws.length; ++i )
      set[ws[i].mainView.id] = true;
   return set;
}

// Windows that did not exist in 'before' (excluding 'exceptView').
function newWindows( before, exceptView )
{
   var out = [];
   var ws = ImageWindow.windows;
   for ( var i = 0; i < ws.length; ++i )
   {
      var id = ws[i].mainView.id;
      if ( !before[id] && ( exceptView == null || id != exceptView.id ) )
         out.push( ws[i] );
   }
   return out;
}

// First open monochrome main view whose id matches the channel pattern
// (previous results and the other channels skipped).
function guessView( channel, taken )
{
   var ws = ImageWindow.windows;
   for ( var i = 0; i < ws.length; ++i )
   {
      var v = ws[i].mainView;
      if ( taken[v.id] || v.image.isColor )
         continue;
      if ( /^(Starless|Stars|Background)/i.test( v.id ) )
         continue;
      if ( channel.pattern.test( v.id ) )
         return v;
   }
   return null;
}

function errorBox( text )
{
   ( new MessageBox( "<p>" + text + "</p>", SCRIPT_TITLE, StdIcon.Error, StdButton.Ok ) ).execute();
}

function checkAbort()
{
   CoreApplication.processEvents();
   if ( console.abortRequested )
      throw new Error( L( "Interrompu par l'utilisateur", "Aborted by user" ) );
}

// SpectrophotometricColorCalibration process icons available on the workspace.
function spccIcons()
{
   var out = [];
   try
   {
      var ids = ProcessInstance.icons();
      for ( var i = 0; i < ids.length; ++i )
      {
         try
         {
            var inst = ProcessInstance.fromIcon( ids[i] );
            if ( inst != null && inst.processId() == "SpectrophotometricColorCalibration" )
               out.push( ids[i] );
         }
         catch ( e ) {}
      }
   }
   catch ( e ) {}
   return out;
}

// ============================================================================
// PixInsight filter database (SPCC filters and sensor QE curves)
// ============================================================================

// Candidate locations of filters.xspd: the user database first (FilterManager
// imports land there), then the one shipped with the core application.
function filterDatabasePaths()
{
   var paths = [];
   function add( dir )
   {
      if ( dir && dir.length > 0 )
         paths.push( dir + "/filters.xspd" );
   }
   try { add( CoreApplication.libDirPath ); } catch ( e ) {}
   try { add( CoreApplication.dirPath + "/library" ); } catch ( e ) {}
   try { add( File.homeDirectory + "/.PixInsight/library" ); } catch ( e ) {}
   try { add( File.homeDirectory + "/Library/PixInsight/library" ); } catch ( e ) {}
   add( "/opt/PixInsight/library" );
   add( "/Applications/PixInsight/library" );
   add( "C:/Program Files/PixInsight/library" );
   return paths;
}

// Parses an .xspd file: elements carrying name= and data= attributes. Returns
// { filters: [ { name, channel, data } ], qe: [ { name, data } ], path }.
// Entries on channel "Q" are sensor QE curves, the others filters (R, G, B,
// L, PAN for broadband OSC/multiband filters).
function parseFilterDatabase( text )
{
   var db = { filters: [], qe: [] };
   var re = /<([A-Za-z_][\w\-]*)\b([^>]*?)(\/?)>/g;
   var m;
   while ( ( m = re.exec( text ) ) != null )
   {
      var tag = m[1], attrText = m[2];
      var attrs = {};
      var ra = /([\w\-:]+)\s*=\s*"([^"]*)"/g, a;
      while ( ( a = ra.exec( attrText ) ) != null )
         attrs[a[1].toLowerCase()] = a[2];
      if ( attrs.name === undefined )
         continue;
      var data = attrs.data;
      if ( data === undefined && m[3] != "/" )
      {
         // data as element text
         var close = text.indexOf( "</" + tag, re.lastIndex );
         if ( close > 0 )
         {
            var inner = text.substring( re.lastIndex, close ).replace( /<!\[CDATA\[|\]\]>/g, "" ).trim();
            if ( /^[\d.,\s\-eE+]+$/.test( inner ) )
               data = inner.replace( /\s+/g, "" );
         }
      }
      if ( data === undefined || data.length == 0 )
         continue;
      // Sensor QE curves are stored as filters on channel "Q".
      var channel = ( attrs.channel || "" ).toUpperCase();
      if ( channel == "Q" || /qe|sensor|device|camera/i.test( tag ) )
         db.qe.push( { name: attrs.name, data: data } );
      else
         db.filters.push( { name: attrs.name, channel: channel, data: data } );
   }
   return db;
}

var FILTER_DB = null;

function loadFilterDatabase()
{
   if ( FILTER_DB != null )
      return FILTER_DB;
   FILTER_DB = { filters: [], qe: [], path: "", tried: [] };
   var paths = filterDatabasePaths();
   var seen = {};
   for ( var i = 0; i < paths.length; ++i )
   {
      var p = paths[i];
      if ( seen[p] )
         continue;
      seen[p] = true;
      FILTER_DB.tried.push( p );
      try
      {
         if ( !File.exists( p ) )
            continue;
         var db = parseFilterDatabase( File.readTextFile( p ) );
         if ( db.filters.length + db.qe.length == 0 )
            continue;
         FILTER_DB.filters = db.filters;
         FILTER_DB.qe = db.qe;
         FILTER_DB.path = p;
         break;
      }
      catch ( e ) {}
   }
   return FILTER_DB;
}

function filterByName( list, name )
{
   for ( var i = 0; i < list.length; ++i )
      if ( list[i].name == name )
         return list[i];
   return null;
}

function previewBackgroundStats( view, rect, sigmas )
{
   var img = view.image;
   var n = img.isColor ? 3 : 1;
   var out = { channels: [], high: 0 };
   try
   {
      if ( rect != null )
         img.selectedRect = rect;
      for ( var c = 0; c < n; ++c )
      {
         img.selectedChannel = c;
         var med = img.median();
         var sigma = 1.4826 * img.MAD( med );
         var limit = Math.min( 1, med + sigmas * sigma );
         var kept = 1;
         try
         {
            var r = ( rect != null ) ? rect : new Rect( 0, 0, img.width, img.height );
            var total = r.width * r.height, above = 0;
            var row = new Float32Array( r.width );
            for ( var y = r.y0; y < r.y1; ++y )
            {
               img.getSamples( row, new Rect( r.x0, y, r.x1, y + 1 ), c );
               for ( var x = 0; x < r.width; ++x )
                  if ( row[x] > limit )
                     ++above;
            }
            kept = 1 - above / total;
         }
         catch ( e ) {}
         out.channels.push( { median: med, sigma: sigma, limit: limit, kept: kept } );
         if ( limit > out.high )
            out.high = limit;
      }
      img.resetSelections();
   }
   catch ( e )
   {
      try { img.resetSelections(); } catch ( e2 ) {}
      throw e;
   }
   return out;
}

// ============================================================================
// Auto STF
// ============================================================================

// Midtones transfer function.
function bbMTF( m, x )
{
   if ( x <= 0 ) return 0;
   if ( x >= 1 ) return 1;
   if ( x == m ) return 0.5;
   return ( m - 1 ) * x / ( ( 2 * m - 1 ) * x - m );
}

// Median and normalized MAD of one channel.
function channelStats( view, c )
{
   var img = view.image;
   try
   {
      img.selectedChannel = c;
      var med = img.median();
      var mad = img.MAD( med );
      img.resetSelections();
      return { median: med, mad: 1.4826 * mad };
   }
   catch ( e )
   {
      try { img.resetSelections(); } catch ( e2 ) {}
      var m = view.computeOrFetchProperty( "Median" );
      var d = view.computeOrFetchProperty( "MAD" );
      return { median: m.at( c ), mad: 1.4826 * d.at( c ) };
   }
}

// Linked automatic screen stretch, as the STF auto stretch: shadows clipped at
// median + shadowsClipping * normalized MAD, midtones set so that the median
// lands on the target background. Display only: the pixels are not changed.
function applyAutoSTF( view, shadowsClipping, targetBackground )
{
   var n = view.image.isColor ? 3 : 1;
   var c0 = 0, median = 0;
   for ( var c = 0; c < n; ++c )
   {
      var s = channelStats( view, c );
      if ( 1 + s.mad != 1 )
         c0 += s.median + shadowsClipping * s.mad;
      median += s.median;
   }
   c0 = Math.min( Math.max( c0 / n, 0 ), 1 );
   var m = bbMTF( targetBackground, median / n - c0 );
   var stf = new ScreenTransferFunction;
   stf.STF = [ [ c0, 1, m, 0, 1 ],
               [ c0, 1, m, 0, 1 ],
               [ c0, 1, m, 0, 1 ],
               [ 0, 1, 0.5, 0, 1 ] ];
   stf.executeOn( view );
   return { c0: c0, m: m };
}

// Same screen stretch as another image (display only).
function applySTF( view, c0, m )
{
   var stf = new ScreenTransferFunction;
   stf.STF = [ [ c0, 1, m, 0, 1 ],
               [ c0, 1, m, 0, 1 ],
               [ c0, 1, m, 0, 1 ],
               [ 0, 1, 0.5, 0, 1 ] ];
   stf.executeOn( view );
}

// ============================================================================
// Background search
// ============================================================================

function squareStats( img, x0, y0, s, weight )
{
   var n = img.isColor ? 3 : 1;
   img.selectedRect = new Rect( x0, y0, x0 + s, y0 + s );
   var score = 0;
   var medians = [];
   for ( var c = 0; c < n; ++c )
   {
      img.selectedChannel = c;
      var med = img.median();
      var mad = 1.4826 * img.MAD( med );
      var mean = img.mean();
      score += med + weight * ( mad + Math.abs( mean - med ) );
      medians.push( med );
   }
   return { x0: x0, y0: y0, score: score, medians: medians };
}

function findBackgroundSquares( view, size, marginPct, weight, count, seed )
{
   var img = view.image;
   var W = img.width, H = img.height;
   var s = Math.round( size );
   s = Math.max( 16, Math.min( s, Math.floor( Math.min( W, H ) / 2 ) ) );
   var mx = Math.round( W * marginPct / 100 ), my = Math.round( H * marginPct / 100 );
   var xMin = mx, yMin = my, xMax = W - mx - s, yMax = H - my - s;
   if ( xMax < xMin || yMax < yMin )
      throw new Error( L( "Image trop petite pour la recherche de fond (taille du carré et marge).",
                          "Image too small for the background search (square size and margin)." ) );
   try
   {
      var step = s;
      var nx = Math.floor( ( xMax - xMin ) / step ) + 1;
      var ny = Math.floor( ( yMax - yMin ) / step ) + 1;
      while ( nx * ny > 6000 )
      {
         step = Math.round( step * 1.5 );
         nx = Math.floor( ( xMax - xMin ) / step ) + 1;
         ny = Math.floor( ( yMax - yMin ) / step ) + 1;
      }
      var cands = [];
      for ( var j = 0; j < ny; ++j )
      {
         for ( var i = 0; i < nx; ++i )
            cands.push( squareStats( img, xMin + i * step, yMin + j * step, s, weight ) );
         if ( ( j & 7 ) == 0 )
            checkAbort();
      }
      if ( seed )
         cands.push( squareStats( img, Math.max( xMin, Math.min( seed.x0, xMax ) ), Math.max( yMin, Math.min( seed.y0, yMax ) ), s, weight ) );
      cands.sort( function( a, b ) { return a.score - b.score; } );

      var keep = Math.min( cands.length, Math.max( 8, Math.round( cands.length * 0.02 ) ) );
      var fine = Math.max( 4, Math.round( s / 4 ) );
      var best = cands[0];
      var seen = {};
      var all = cands.slice();
      for ( var k = 0; k < keep; ++k )
      {
         var c = cands[k];
         for ( var dy = -step; dy <= step; dy += fine )
            for ( var dx = -step; dx <= step; dx += fine )
            {
               var x0 = c.x0 + dx, y0 = c.y0 + dy;
               if ( x0 < xMin || y0 < yMin || x0 > xMax || y0 > yMax )
                  continue;
               var key = x0 + "," + y0;
               if ( seen[key] )
                  continue;
               seen[key] = true;
               var r = squareStats( img, x0, y0, s, weight );
               all.push( r );
               if ( r.score < best.score )
                  best = r;
            }
         checkAbort();
      }
      img.resetSelections();

      var n = Math.max( 1, Math.round( count ) );
      var kept = [ best ];
      if ( n > 1 )
      {
         all.sort( function( a, b ) { return a.score - b.score; } );
         for ( var q = 0; q < all.length && kept.length < n; ++q )
         {
            var ok = true;
            for ( var t = 0; t < kept.length && ok; ++t )
               if ( Math.max( Math.abs( all[q].x0 - kept[t].x0 ), Math.abs( all[q].y0 - kept[t].y0 ) ) < 2 * s )
                  ok = false;
            if ( ok )
               kept.push( all[q] );
         }
      }
      var squares = [];
      for ( var u = 0; u < kept.length; ++u )
         squares.push( { rect: new Rect( kept[u].x0, kept[u].y0, kept[u].x0 + s, kept[u].y0 + s ),
                         medians: kept[u].medians, score: kept[u].score } );
      return { squares: squares, tested: cands.length + Object.keys( seen ).length };
   }
   catch ( e )
   {
      try { img.resetSelections(); } catch ( e2 ) {}
      throw e;
   }
}

// ----------------------------------------------------------------------------
// Size of the background square
// ----------------------------------------------------------------------------

var SQUARE_ASK_SECONDS = 60;

function medianOf( values )
{
   var a = Float64Array.from( values ).sort();
   return a.length == 0 ? 0 : 0.5 * ( a[( a.length - 1 ) >> 1] + a[a.length >> 1] );
}

function smallerBackgroundSquare( view, size, marginPct )
{
   var img = view.image, W = img.width, H = img.height, nc = img.isColor ? 3 : 1;
   var b = Math.max( 8, Math.round( Math.sqrt( W * H ) / 680 ) ), smallest = 4;
   var mx = Math.ceil( W * marginPct / 100 ), my = Math.ceil( H * marginPct / 100 );
   var w = Math.floor( ( W - 2 * mx ) / b ), h = Math.floor( ( H - 2 * my ) / b );
   var m = Math.round( size / b );
   if ( m <= smallest || w < 2 * m || h < 2 * m )
      return null;

   var D = new Float64Array( w * h ), cell = new Float32Array( b * b );
   var rows = new Float32Array( w * b * b ), chan = nc > 1 ? new Float32Array( rows.length ) : null;
   for ( var j = 0; j < h; ++j )
   {
      var rect = new Rect( mx, my + j * b, mx + w * b, my + ( j + 1 ) * b );
      img.getSamples( rows, rect, 0 );
      for ( var c = 1; c < nc; ++c )
      {
         img.getSamples( chan, rect, c );
         for ( var q = 0; q < rows.length; ++q )
            rows[q] += chan[q];
      }
      for ( var i = 0; i < w; ++i )
      {
         for ( var y = 0, n = 0; y < b; ++y )
            for ( var x = 0, k = y * w * b + i * b; x < b; ++x )
               cell[n++] = rows[k + x];
         cell.sort();
         D[j * w + i] = 0.5 * ( cell[( n - 1 ) >> 1] + cell[n >> 1] ) / nc;
      }
      if ( ( j & 31 ) == 0 )
         checkAbort();
   }

   var field = medianOf( D ), w1 = w + 1;
   var S = new Float64Array( w1 * ( h + 1 ) ), Q = new Float64Array( S.length );
   for ( var j = 0; j < h; ++j )
      for ( var i = 0, a = 0, a2 = 0; i < w; ++i )
      {
         var d = D[j * w + i] - field;
         a += d; a2 += d * d;
         S[( j + 1 ) * w1 + i + 1] = S[j * w1 + i + 1] + a;
         Q[( j + 1 ) * w1 + i + 1] = Q[j * w1 + i + 1] + a2;
      }
   function darkest( m )
   {
      var best = null, n = m * m;
      for ( var j = 0; j + m <= h; ++j )
         for ( var i = 0, r0 = j * w1, r1 = ( j + m ) * w1; i + m <= w; ++i )
         {
            var a = ( S[r1 + i + m] - S[r0 + i + m] - S[r1 + i] + S[r0 + i] ) / n;
            if ( best != null && a >= best.score )
               continue;
            var a2 = ( Q[r1 + i + m] - Q[r0 + i + m] - Q[r1 + i] + Q[r0 + i] ) / n;
            var score = a + Math.sqrt( Math.max( 0, a2 - a * a ) );
            if ( best == null || score < best.score )
               best = { score: score, level: a, i: i, j: j };
         }
      return best;
   }
   function scatter( m, s )
   {
      var v = [];
      for ( var j = s.j; j < s.j + m; ++j )
         for ( var i = s.i; i < s.i + m; ++i )
            v.push( D[j * w + i] );
      var c = medianOf( v );
      return 1.4826 * medianOf( v.map( function( t ) { return Math.abs( t - c ); } ) );
   }

   var spots = {}, found = null;
   function spot( m )
   {
      if ( spots[m] === undefined )
         spots[m] = darkest( m );
      return spots[m];
   }
   while ( m > smallest )
   {
      var here = spot( m ), sigma = scatter( m, here ), next = 0;
      if ( !( sigma > 0 ) )
         break;
      for ( var k = m - 1; k >= smallest && next == 0; --k )
         if ( here.level - spot( k ).level > sigma * Math.sqrt( 2 * Math.log( w * h / k / k ) ) )
            next = k;
      if ( next == 0 )
         break;
      m = next;
      found = { size: m * b, x0: mx + spot( m ).i * b, y0: my + spot( m ).j * b };
   }
   return found;
}

var SquareSizeDialog = class extends Dialog {
constructor( size, found )
{
   super();
   var self = this, left = SQUARE_ASK_SECONDS;
   this.windowTitle = SCRIPT_TITLE;
   this.label = new Label( this );
   this.label.wordWrapping = true;
   this.label.useRichText = true;
   this.label.setScaledMinWidth( 460 );
   this.label.text = format( L( "<p><b>Le carré de fond de %d px semble trop grand pour ce champ.</b></p>" +
                                "<p>Un carré de %d px trouve un ciel nettement plus sombre. Utiliser cette taille pour ce traitement ?</p>",
                                "<p><b>The %d px background square looks too large for this field.</b></p>" +
                                "<p>A %d px square finds a clearly darker sky. Use this size for this run?</p>" ), size, found.size );
   this.yes = new PushButton( this );
   this.yes.text = format( L( "Prendre %d px", "Use %d px" ), found.size );
   this.yes.onClick = function() { self.ok(); };
   this.no = new PushButton( this );
   this.no.onClick = function() { self.cancel(); };
   this.showLeft = function() { self.no.text = format( L( "Garder %d px (%d s)", "Keep %d px (%d s)" ), size, left ); };
   this.showLeft();
   this.timer = new Timer( 1, true );
   this.timer.onTimeout = function()
   {
      if ( --left <= 0 )
         self.cancel();
      else
         self.showLeft();
   };
   this.onShow = function() { self.timer.start(); };
   this.onHide = function() { self.timer.stop(); };
   var buttons = new HorizontalSizer;
   buttons.spacing = 8;
   buttons.addStretch();
   buttons.add( this.yes );
   buttons.add( this.no );
   this.sizer = new VerticalSizer;
   this.sizer.margin = 12;
   this.sizer.spacing = 12;
   this.sizer.add( this.label );
   this.sizer.add( buttons );
   this.adjustToContents();
}
};

function searchBackgroundSquares( view, p, scale )
{
   var size = Math.max( 16, Math.round( p.bgSize*( scale || 1 ) ) ), found = null;
   if ( p.bgCheckSize )
      found = smallerBackgroundSquare( view, size, p.bgMargin );
   if ( found != null )
   {
      console.warningln( "<end><cbr>** " + format( L( "Carré de fond : %d px semble trop grand pour ce champ, %d px trouve un ciel plus sombre.",
                                                      "Background square: %d px looks too large for this field, %d px finds a darker sky." ), size, found.size ) );
      if ( ( new SquareSizeDialog( size, found ) ).execute() != StdDialogCode.Ok )
         found = null;
      bbLog( format( L( "Taille du carré retenue : %d px", "Square size used: %d px" ), found != null ? found.size : size ) );
   }
   var r = findBackgroundSquares( view, found != null ? found.size : size, p.bgMargin, p.bgWeight, p.bgCount, found );
   bbLog( format( L( "%d carrés testés", "%d squares tested" ), r.tested ) );
   return r.squares;
}

// Rectangle of an existing preview, given its full id ("image->preview").
function previewRect( fullId )
{
   var pv = findView( fullId );
   if ( pv == null || !pv.isPreview )
      throw new Error( L( "Preview de fond introuvable : ", "Background preview not found: " ) + fullId );
   return pv.window.previewRect( pv );
}

// Previews on the squares: the best one gets 'name', the others name_2, name_3...
// Returns the full id of the best one.
function createSquarePreviews( view, squares, name )
{
   var w = view.window, first = "";
   for ( var k = 0; k < squares.length; ++k )
   {
      var pv = w.createPreview( squares[k].rect, ( k == 0 ) ? name : name + "_" + ( k + 1 ) );
      if ( k == 0 )
         first = view.id + "->" + pv.id;
   }
   return first;
}

// Console line per square: rectangle and per-channel medians on 'view'; on a
// color image also R-G and B-G, the color offsets between squares.
function logSquares( view, squares )
{
   var img = view.image;
   var s = squares[0].rect.width;
   for ( var k = 0; k < squares.length; ++k )
   {
      var r = squares[k].rect;
      var st = squareStats( img, r.x0, r.y0, s, 0 );
      var m = st.medians;
      var msg = format( L( "Carré %d%s : x %d-%d, y %d-%d", "Square %d%s: x %d-%d, y %d-%d" ),
                        k + 1, ( k == 0 ) ? L( " (référence)", " (reference)" ) : "", r.x0, r.x1, r.y0, r.y1 );
      if ( m.length == 3 )
         msg += format( L( " ; médianes R %.6f, G %.6f, B %.6f ; R-G %+.2e, B-G %+.2e",
                           "; medians R %.6f, G %.6f, B %.6f; R-G %+.2e, B-G %+.2e" ),
                        m[0], m[1], m[2], m[0] - m[1], m[2] - m[1] );
      else
         msg += format( L( " ; médiane %.6f", "; median %.6f" ), m[0] );
      bbLog( msg );
   }
   img.resetSelections();
}

// FITS keywords BGSQ1, BGSQ2... = "x0,y0,x1,y1" of each square (BGSQ1 = the
// reference), plus BGSQSRC = image the squares were searched on: they survive
// a save and the later processing, unlike previews.
function addSquareKeywords( window, squares, source )
{
   var kw = [];
   var old = window.keywords;
   for ( var i = 0; i < old.length; ++i )
      if ( !/^BGSQ/.test( old[i].name ) )
         kw.push( old[i] );
   for ( var k = 0; k < squares.length; ++k )
   {
      var r = squares[k].rect;
      kw.push( new FITSKeyword( "BGSQ" + ( k + 1 ), "'" + r.x0 + "," + r.y0 + "," + r.x1 + "," + r.y1 + "'",
                                ( k == 0 ) ? "Background square x0,y0,x1,y1 (reference)" : "Background square x0,y0,x1,y1" ) );
   }
   kw.push( new FITSKeyword( "BGSQSRC", "'" + source + "'", "Image the background squares were searched on" ) );
   window.keywords = kw;
}

// ============================================================================
// Tool instances
// ============================================================================

function makeChannelCombination( p )
{
   var P = new ChannelCombination;
   P.colorSpace = ChannelCombination.RGB;
   P.channels = [ [ true, p.rId ], [ true, p.gId ], [ true, p.bId ] ];
   P.inheritAstrometricSolution = true;
   return P;
}

// Loads into a MultiscaleGradientCorrection instance the MARS database files
// configured by the user in that process. Returns the number of files.
function loadMARSFiles( P )
{
   P.command = "set-default-database-files";
   P.executeGlobal();
   P.command = "";
   return P.marsDatabaseFiles.length;
}

// Why the gradient correction cannot run on this installation, or "".
function gradientUnavailableReason()
{
   if ( typeof SpectrophotometricFluxCalibration == "undefined" || typeof MultiscaleGradientCorrection == "undefined" )
      return L( "Le retrait de gradient a besoin des process SpectrophotometricFluxCalibration et MultiscaleGradientCorrection.",
                "The gradient correction needs the SpectrophotometricFluxCalibration and MultiscaleGradientCorrection processes." );
   var P = new MultiscaleGradientCorrection;
   if ( P.autoScaleFactors === undefined || P.edgeCorrection === undefined )
      return L( "Cette version de MultiscaleGradientCorrection est trop ancienne : mets PixInsight à jour (Resources > Updates).",
                "This version of MultiscaleGradientCorrection is too old: update PixInsight (Resources > Updates)." );
   var files = 0;
   try { files = loadMARSFiles( P ); } catch ( e ) {}
   if ( files == 0 )
      return L( "Aucune base MARS n'est configurée. Télécharge les fichiers MARS (.xmars) sur le site de PixInsight, puis " +
                "déclare-les comme fichiers par défaut dans le process MultiscaleGradientCorrection.",
                "No MARS database is configured. Download the MARS files (.xmars) from the PixInsight website, then " +
                "select them as the default files in the MultiscaleGradientCorrection process." );
   if ( typeof Gaia != "undefined" )
   {
      var release = Gaia.DataRelease_BestAvailable_SP !== undefined ? Gaia.DataRelease_BestAvailable_SP : Gaia.DataRelease_3_SP;
      if ( !gaiaReleaseValid( release ) )
         return L( "Aucune base Gaia spectrophotométrique locale (DR4/SP ou DR3/SP) n'est configurée dans le process Gaia.",
                   "No local Gaia spectrophotometric database (DR4/SP or DR3/SP) is configured in the Gaia process." );
   }
   return "";
}

// Flux calibration, required by MultiscaleGradientCorrection. The RGB image
// takes the filters and the sensor chosen for SPCC, the L takes its own filter.
function makeSPFC( p, isL )
{
   var P = new SpectrophotometricFluxCalibration;
   var C = makeSPCCBase( p );
   var keys = [ "deviceQECurve", "deviceQECurveName" ];
   if ( !isL )
      keys = keys.concat( [ "narrowbandMode",
                            "redFilterTrCurve", "redFilterName", "redFilterWavelength", "redFilterBandwidth",
                            "greenFilterTrCurve", "greenFilterName", "greenFilterWavelength", "greenFilterBandwidth",
                            "blueFilterTrCurve", "blueFilterName", "blueFilterWavelength", "blueFilterBandwidth" ] );
   for ( var i = 0; i < keys.length; ++i )
      if ( C[keys[i]] !== undefined && P[keys[i]] !== undefined )
         P[keys[i]] = C[keys[i]];
   if ( isL )
   {
      var f = filterByName( loadFilterDatabase().filters, p.spfcFilterL );
      if ( f != null ) { P.grayFilterName = f.name; P.grayFilterTrCurve = f.data; }
      bbLog( format( L( "Filtre L : %s ; capteur : %s", "L filter: %s; sensor: %s" ), P.grayFilterName, P.deviceQECurveName ) );
   }
   else
      bbLog( format( L( "Filtres R/G/B : %s / %s / %s ; capteur : %s", "R/G/B filters: %s / %s / %s; sensor: %s" ),
                   P.redFilterName, P.greenFilterName, P.blueFilterName, P.deviceQECurveName ) );
   P.generateGraphs = false;
   P.generateStarMaps = false;
   P.generateTextFiles = false;
   return P;
}

function makeMGC( p )
{
   var P = new MultiscaleGradientCorrection;
   if ( loadMARSFiles( P ) == 0 )
      throw new Error( L( "Aucune base MARS n'est configurée dans MultiscaleGradientCorrection.",
                          "No MARS database is configured in MultiscaleGradientCorrection." ) );
   P.useMARSDatabase = true;
   P.grayMARSFilter = "L";
   P.redMARSFilter = "R";
   P.greenMARSFilter = "G";
   P.blueMARSFilter = "B";
   P.gradientScale = Math.round( p.mgcScale );
   P.structureSeparation = Math.round( p.mgcSeparation );
   P.modelSmoothness = p.mgcSmoothness;
   P.autoScaleFactors = true;
   P.edgeCorrection = p.mgcEdgeCorrection;
   P.edgeAggressiveness = Math.round( p.mgcEdgeAggressiveness );
   P.showGradientModel = p.mgcShowModel;
   return P;
}

function makeBackgroundNeutralization( p, referenceId, high, target )
{
   var P = new BackgroundNeutralization;
   P.backgroundReferenceViewId = referenceId;
   P.backgroundLow = p.bnLow;
   P.backgroundHigh = high;
   P.useROI = false;
   P.mode = BackgroundNeutralization[p.bnMode] !== undefined
            ? BackgroundNeutralization[p.bnMode] : BackgroundNeutralization.TargetBackground;
   P.targetBackground = target;
   return P;
}

function makeBlurX( p, correctOnly )
{
   var P = new BlurXTerminator;
   P.ml_version = 0;
   P.correct_only = correctOnly;
   P.sharpen_stars = p.bxtSharpenStars;
   P.adjust_star_halos = p.bxtAdjustStarHalos;
   P.nonstellar_diameter = p.bxtPSFDiameter;
   P.auto_nonstellar_psf = p.bxtAutoPSF;
   P.sharpen_nonstellar = p.bxtSharpenNonstellar;
   P.lunar_planetary = false;
   P.overlap = 0.50;
   return P;
}

// Asks the Gaia process whether a local data release is installed and usable.
function gaiaReleaseValid( release )
{
   if ( typeof Gaia == "undefined" || release === undefined )
      return false;
   try
   {
      var G = new Gaia;
      G.command = "get-info";
      G.dataRelease = release;
      G.verbosity = 0;
      G.executeGlobal();
      return G.isValid;
   }
   catch ( e )
   {
      return false;
   }
}

// Local fallback for the automatic catalog. With no usable astrometric Gaia
// database (DR4 or DR3), the automatic catalog of ImageSolver goes online,
// even when a spectrophotometric database installed for SPCC (DR4/SP or
// DR3/SP) holds the positions of the stars. In that case only, solve with
// that local database instead. Any other setting is left as it is.
function useLocalSpectrophotometricCatalog( cfg )
{
   if ( typeof CatalogMode == "undefined" || cfg.catalogMode != CatalogMode.Automatic )
      return;
   if ( typeof Gaia == "undefined" || gaiaReleaseValid( Gaia.DataRelease_BestAvailable ) )
      return;
   var candidates = [ [ Gaia.DataRelease_4_SP, "GaiaDR4SP_XPSD", "Gaia DR4/SP" ],
                      [ Gaia.DataRelease_3_SP, "GaiaDR3SP_XPSD", "Gaia DR3/SP" ] ];
   for ( var i = 0; i < candidates.length; ++i )
   {
      var c = candidates[i];
      if ( c[0] === undefined || typeof CatalogRegistry == "undefined" || CatalogRegistry.findById( c[1] ) === null )
         continue;
      if ( gaiaReleaseValid( c[0] ) )
      {
         cfg.catalogMode = CatalogMode.LocalXPSDServer;
         cfg.catalog = c[1];
         bbLog( L( "ImageSolver : pas de base Gaia astrométrique locale utilisable, résolution avec la base locale " + c[2] + " au lieu du catalogue en ligne.",
                   "ImageSolver: no usable local astrometric Gaia database, solving with the local " + c[2] + " database instead of the online catalog." ) );
         return;
      }
   }
}

// Plate solving with the ImageSolver engine (library mode, no dialog). The
// engine reads focal length, pixel size and coordinates from the image
// metadata and the solver settings saved by the ImageSolver script; only the
// options below are overridden.
function runImageSolver( window, p )
{
   var engine = new ImageSolver;
   engine.initialize( window, false /*prioritizeSettings*/ );
   var cfg = engine.solverCfg;
   useLocalSpectrophotometricCatalog( cfg );
   function set( key, value )
   {
      if ( cfg !== undefined && cfg !== null && key in cfg )
         cfg[key] = value;
   }
   set( "useActive", true );
   set( "autoMagnitude", true );
   set( "distortionCorrection", p.solveDistortion );
   set( "generateErrorImg", false );
   set( "showStars", false );
   set( "showStarMatches", false );
   set( "showSimplifiedSurfaces", false );
   set( "showDistortion", false );
   set( "generateDistortModel", false );
   engine.solveImage( window );
   try { console.writeln( window.astrometricSolutionSummary().trim() ); } catch ( e ) {}
}

// Filters, sensor and other settings shared by SPCC and SPFC.
function makeSPCCBase( p )
{
   var P = null;
   if ( p.spccIcon.length > 0 )
   {
      P = ProcessInstance.fromIcon( p.spccIcon );
      if ( P == null || P.processId() != "SpectrophotometricColorCalibration" )
         throw new Error( L( "L'icône de process SPCC « " + p.spccIcon + " » est introuvable.",
                             "SPCC process icon \"" + p.spccIcon + "\" not found." ) );
   }
   else
      P = new SpectrophotometricColorCalibration;
   // Filters and sensor from the PixInsight filter database, when chosen.
   var db = loadFilterDatabase();
   var fr = filterByName( db.filters, p.spccFilterR );
   var fg = filterByName( db.filters, p.spccFilterG );
   var fb = filterByName( db.filters, p.spccFilterB );
   var qe = filterByName( db.qe, p.spccQE );
   if ( fr != null ) { P.redFilterName = fr.name;   P.redFilterTrCurve = fr.data; }
   if ( fg != null ) { P.greenFilterName = fg.name; P.greenFilterTrCurve = fg.data; }
   if ( fb != null ) { P.blueFilterName = fb.name;  P.blueFilterTrCurve = fb.data; }
   if ( qe != null ) { P.deviceQECurveName = qe.name; P.deviceQECurve = qe.data; }
   return P;
}

// SPCC: settings of the chosen process icon (filters, sensor, white
// reference, catalog...), or the process defaults; only the background
// neutralization block is set by the script.
function makeSPCC( p, roi )
{
   var P = makeSPCCBase( p );
   P.applyCalibration = true;
   bbLog( format( L( "Filtres R/G/B : %s / %s / %s ; capteur : %s", "R/G/B filters: %s / %s / %s; sensor: %s" ),
                P.redFilterName, P.greenFilterName, P.blueFilterName, P.deviceQECurveName ) );

   P.neutralizeBackground = p.spccNeutralize;
   P.backgroundReferenceViewId = "";
   if ( roi != null && p.spccUseROI )
   {
      P.backgroundUseROI = true;
      P.backgroundROIX0 = roi.x0;
      P.backgroundROIY0 = roi.y0;
      P.backgroundROIX1 = roi.x1;
      P.backgroundROIY1 = roi.y1;
   }
   else
      P.backgroundUseROI = false;
   P.generateGraphs = p.spccGraphs;
   P.generateStarMaps = false;
   P.generateTextFiles = false;
   return P;
}

function makeStarX( p )
{
   var P = new StarXTerminator;
   P.ml_version = 0;
   P.output_stars = true;
   P.unscreen = p.sxtUnscreen;
   P.remove_stars = true;
   P.remove_spikes = true;
   P.remove_aureoles = false;
   P.remove_reflections = false;
   P.overlap = 0.50;
   return P;
}

var NXT_MIRROR_MARGIN = 32;

function executeNoiseXMirrored( P, view )
{
   var M = NXT_MIRROR_MARGIN;
   var img = view.image;
   var W = img.width, H = img.height;
   if ( W <= M || H <= M )
      return P.executeOn( view );
   var w = new ImageWindow( W + 2*M, H + 2*M, img.numberOfChannels, 32, true, img.isColor,
                            uniqueId( "NXT_margin" ) );
   try
   {
      var PM = new PixelMath;
      PM.useSingleExpression = true;
      PM.symbols = "sx, sy";
      PM.expression = "sx = x() - " + M + "; sy = y() - " + M + "; " +
         "sx = iif( sx < 0, -sx, iif( sx > " + (W - 1) + ", " + (2*(W - 1)) + " - sx, sx ) ); " +
         "sy = iif( sy < 0, -sy, iif( sy > " + (H - 1) + ", " + (2*(H - 1)) + " - sy, sy ) ); " +
         "pixel( " + view.id + ", sx, sy )";
      PM.createNewImage = false;
      PM.rescale = false;
      PM.truncate = false;
      if ( !PM.executeOn( w.mainView ) )
         throw new Error( L( "Marge miroir : PixelMath a échoué", "Mirror margin: PixelMath failed" ) );
      if ( !P.executeOn( w.mainView ) )
         return false;
      var C = new Crop;
      C.mode = Crop.AbsolutePixels;
      C.leftMargin = C.topMargin = C.rightMargin = C.bottomMargin = -M;
      if ( !C.executeOn( w.mainView ) || w.mainView.image.width != W || w.mainView.image.height != H )
         throw new Error( L( "Marge miroir : le recadrage a échoué", "Mirror margin: crop failed" ) );
      view.beginProcess();
      view.image.assign( w.mainView.image );
      view.endProcess();
   }
   finally
   {
      w.forceClose();
   }
   return true;
}

function makeNoiseX( p )
{
   var P = new NoiseXTerminator;
   P.ml_version = 0;
   P.enable_color_separation = p.nxtColorSep;
   P.enable_frequency_separation = p.nxtFreqSep;
   P.denoise = p.nxtDenoise;
   P.detail = p.nxtDetail;
   P.iterations = Math.round( p.nxtIterations );
   P.denoise_intensity = p.nxtDenoiseIntensity;
   P.denoise_color = p.nxtDenoiseColor;
   P.denoise_high_freq = p.nxtDenoiseHF;
   P.denoise_low_freq = p.nxtDenoiseLF;
   P.denoise_intensity_high_freq = p.nxtDenoiseIntensityHF;
   P.denoise_intensity_low_freq = p.nxtDenoiseIntensityLF;
   P.denoise_color_high_freq = p.nxtDenoiseColorHF;
   P.denoise_color_low_freq = p.nxtDenoiseColorLF;
   P.frequency_scale = p.nxtFrequencyScale;
   P.overlap = 0.50;
   return P;
}

// NoiseXTerminator on the monochrome L: color separation does not apply. The
// denoise amounts are the ones shown in the NoiseXTerminator group: the
// intensity values when color separation is on, the plain ones otherwise.
function makeNoiseXL( p )
{
   var P = makeNoiseX( p );
   var cs = p.nxtColorSep;
   P.enable_color_separation = false;
   P.denoise = cs ? p.nxtDenoiseIntensity : p.nxtDenoise;
   P.denoise_high_freq = cs ? p.nxtDenoiseIntensityHF : p.nxtDenoiseHF;
   P.denoise_low_freq = cs ? p.nxtDenoiseIntensityLF : p.nxtDenoiseLF;
   return P;
}

// StarXTerminator on the L: starless only, no star image.
function makeStarXL( p )
{
   var P = makeStarX( p );
   P.output_stars = false;
   return P;
}

// Working copy of a monochrome main view (the master stays untouched).
function copyView( src, id )
{
   var img = src.image;
   var w = new ImageWindow( img.width, img.height, img.numberOfChannels, img.bitsPerSample,
                            img.isReal, img.isColor, id );
   var v = w.mainView;
   v.beginProcess( UndoFlag_NoSwapFile );
   v.image.assign( img );
   v.endProcess();
   try { w.keywords = src.window.keywords; } catch ( e ) {}
   try { w.copyAstrometricSolution( src.window ); } catch ( e ) {}
   return v;
}

// ============================================================================
// Star width and drizzle
// ============================================================================

// Under this star width, in pixels, the stars are too small to be removed cleanly:
// the dialog suggests a drizzle 2x master.
var SMALL_STARS = 2.5;

function medianOfSamples( a )
{
   var s = Float32Array.from( a ).sort();
   return s.length > 0 ? s[s.length >> 1] : 0;
}

function madOfSamples( a, m )
{
   return 1.4826 * medianOfSamples( a.map( function( v ) { return Math.abs( v - m ); } ) );
}

// Median FWHM of the stars, in pixels, on the center of the image. For each bright,
// unsaturated and isolated peak: Gaussian through its three central samples, on both
// axes. Returns 0 when there are not enough stars.
function measureStarWidth( view )
{
   var img = view.image;
   var W = Math.min( 3000, img.width ), H = Math.min( 3000, img.height );
   if ( W < 64 || H < 64 )
      return 0;
   var x0 = ( img.width - W ) >> 1, y0 = ( img.height - H ) >> 1;
   var a = new Float32Array( W*H );
   img.getSamples( a, new Rect( x0, y0, x0 + W, y0 + H ), img.isColor ? 1 : 0 );

   var sub = [], maximum = 0;
   for ( var k = 0; k < a.length; ++k )
   {
      if ( k % 53 == 0 )
         sub.push( a[k] );
      if ( a[k] > maximum )
         maximum = a[k];
   }
   sub = Float32Array.from( sub );
   var background = medianOfSamples( sub );
   var low = background + 60*madOfSamples( sub, background ), high = 0.5*maximum;

   var ring = [ [10,0], [0,10], [-10,0], [0,-10], [10,10], [-10,-10], [10,-10], [-10,10] ];
   var widths = [];
   for ( var y = 12; y < H - 12; ++y )
      for ( var x = 12; x < W - 12; ++x )
      {
         var c = a[y*W + x];
         if ( !( c >= low ) || c > high )
            continue;
         var peak = true;
         for ( var j = -3; j <= 3 && peak; ++j )
            for ( var i = -3; i <= 3; ++i )
               if ( ( i != 0 || j != 0 ) && a[( y + j )*W + x + i] >= c )
               {
                  peak = false;
                  break;
               }
         if ( !peak )
            continue;
         var b = ring.map( function( q ) { return a[( y + q[1] )*W + x + q[0]]; } )
                     .sort( function( p, q ) { return p - q; } )[3];
         var variance = 0;
         [ 1, W ].forEach( function( o ) {
            var p = Math.max( a[y*W + x - o] - b, 1e-9 ), n = Math.max( a[y*W + x + o] - b, 1e-9 );
            variance += 0.5/Math.max( 2*Math.log( c - b ) - Math.log( p ) - Math.log( n ), 1e-3 );
         } );
         widths.push( 2.3548*Math.sqrt( variance ) );
      }
   return widths.length >= 20 ? medianOfSamples( widths ) : 0;
}

// Drizzle scale of a master, read from its processing history (1 when not drizzled).
function drizzleScale( view )
{
   try
   {
      var history = view.initialProcessing;
      for ( var i = 0; history != null && i < history.length; ++i )
      {
         var P = history.at( i );
         if ( P.processId() == "DrizzleIntegration" )
            return P.scale;
      }
   }
   catch ( e ) {}
   return 1;
}

function isDrizzle2x( view )
{
   return Math.abs( drizzleScale( view ) - 2 ) < 0.01;
}

// Mean of 2x2 pixels: from a drizzle 2x image back to the native size.
function reduceByTwo( view )
{
   var P = new IntegerResample;
   P.zoomFactor = -2;
   P.downsamplingMode = IntegerResample.Average;
   P.noGUIMessages = true;
   if ( !P.executeOn( view ) )
      throw new Error( L( "La réduction en 1x a échoué", "The reduction to 1x failed" ) );
}

// Before StarXTerminator: reduced copy with stars, which carries the astrometric solution.
function keepStarsForSolution( ctx, reduce )
{
   if ( !reduce || !ctx.target.window.hasAstrometricSolution )
      return;
   ctx.withStars = copyView( ctx.target, uniqueId( "With_stars_tmp" ) ).window;
   reduceByTwo( ctx.withStars.mainView );
   solveReduced( ctx.withStars, ctx.p );
}

// True when every selected master is drizzle 2x and the reduction is requested.
function reductionNeeded( p )
{
   return p.drizzleReduce && [ p.rId, p.gId, p.bId ].concat( p.lId.length > 0 ? [ p.lId ] : [] ).every( function( id ) {
      var v = findView( id );
      return v != null && isDrizzle2x( v );
   } );
}

function scaleRect( r, f )
{
   return new Rect( Math.floor( r.x0*f ), Math.floor( r.y0*f ), Math.floor( r.x1*f ), Math.floor( r.y1*f ) );
}

function scaleSquares( squares, f )
{
   return squares == null ? null : squares.map( function( q ) {
      return { rect: scaleRect( q.rect, f ), medians: q.medians, score: q.score };
   } );
}

// The reduction to 1x drops the astrometric solution: the reduced image with stars is
// solved again, and its solution is given to the starless and star images.
function solveReduced( window, p )
{
   try
   {
      runImageSolver( window, p );
   }
   catch ( e )
   {
      checkAbort();
   }
   if ( !window.hasAstrometricSolution )
      console.warningln( "<end><cbr>** " + L( "Solution astrométrique perdue à la réduction en 1x : relance ImageSolver sur l'image avec étoiles.",
                                              "Astrometric solution lost by the reduction to 1x: run ImageSolver again on the image with stars." ) );
}

// Reduction to 1x of the image, its previews, the star image and the background squares.
function reductionStep( isL )
{
   return { name: L( "Réduction en 1x", "Reduction to 1x" ) + ( isL ? " (L)" : "" ), run: function( ctx )
   {
      var w = ctx.target.window;
      var previews = w.previews.map( function( v ) { return { id: v.id, rect: w.previewRect( v ) }; } );
      var solved = w.hasAstrometricSolution;
      w.deletePreviews();
      reduceByTwo( ctx.target );
      previews.forEach( function( q ) { w.createPreview( scaleRect( q.rect, 0.5 ), q.id ); } );
      if ( ctx.stars != null )
         reduceByTwo( ctx.stars );
      if ( ctx.withStars == null )
      {
         if ( solved )
            solveReduced( w, ctx.p );
      }
      else
      {
         if ( ctx.withStars.hasAstrometricSolution )
            [ ctx.target, ctx.stars ].forEach( function( v ) {
               if ( v != null )
                  v.window.copyAstrometricSolution( ctx.withStars );
            } );
         ctx.withStars.forceClose();
         ctx.withStars = null;
      }
      ctx.squares = scaleSquares( ctx.squares, 0.5 );
      bbLog( format( "%d x %d px", ctx.target.image.width, ctx.target.image.height ) );
   } };
}

// ============================================================================
// Steps
// ============================================================================

// Plate solving step, shared by the RGB image and the L.
function solveStep( name )
{
   return { name: name, run: function( ctx )
   {
      if ( ctx.target.window.hasAstrometricSolution && !ctx.p.solveForce )
      {
         bbLog( L( "Solution astrométrique déjà présente, ImageSolver sauté.",
                 "Astrometric solution already present, ImageSolver skipped." ) );
         return;
      }
      runImageSolver( ctx.target.window, ctx.p );
      if ( !ctx.target.window.hasAstrometricSolution )
         throw new Error( L( "ImageSolver n'a pas résolu l'image (métadonnées FITS manquantes ?).",
                             "ImageSolver did not solve the image (missing FITS metadata?)." ) );
   } };
}

// Gradient correction: flux calibration, then MultiscaleGradientCorrection.
// Two steps, shared by the RGB image and the L.
function gradientSteps( isL, secondPass )
{
   var suffix = isL ? " (L)" : "";
   var steps = [
      { name: "SpectrophotometricFluxCalibration" + suffix, run: function( ctx )
      {
         if ( !makeSPFC( ctx.p, isL ).executeOn( ctx.target ) )
            throw new Error( "SpectrophotometricFluxCalibration" + suffix + L( " a échoué", " failed" ) );
      } },
      { name: "MultiscaleGradientCorrection" + suffix, run: function( ctx )
      {
         var before = windowIdSet();
         var P = makeMGC( ctx.p );
         if ( !P.executeOn( ctx.target ) )
            throw new Error( "MultiscaleGradientCorrection" + suffix + L( " a échoué (champ hors de la base MARS ?)",
                                                                          " failed (field not covered by the MARS database?)" ) );
         for ( var c = 0; c < P.channelData.length; ++c )
            bbLog( format( L( "Filtre MARS %s : facteur d'échelle %.4f", "MARS filter %s: scale factor %.4f" ),
                         P.channelData[c][0], P.channelData[c][5] ) );
         var extra = newWindows( before, ctx.target );
         for ( var i = 0; i < extra.length; ++i )
         {
            extra[i].mainView.id = uniqueId( "Background_" + ( isL ? ctx.p.outStarlessL : ctx.p.outStarless ) );
            bbLog( L( "Fenêtre annexe : ", "Extra window: " ) + extra[i].mainView.id );
            ctx.backgrounds.push( extra[i].mainView );
         }
      } } ];
   if ( secondPass )
      steps.push( { name: "GradientCorrection" + suffix, run: function( ctx )
      {
         var P = new GradientCorrection;
         P.scale = 8;
         P.generateGradientModel = false;
         if ( !P.executeOn( ctx.target ) )
            throw new Error( "GradientCorrection" + suffix + L( " a échoué", " failed" ) );
      } } );
   return steps;
}

// Each step gets the context: { p, target (View), roi (Rect), previewId,
// backgrounds [View], stars (View) }. Steps run in this order.
function buildSteps( p, reduce )
{
   var steps = [];

   if ( p.solveEnabled )
      steps.push( solveStep( "ImageSolver" ) );

   if ( p.mgcEnabled )
      steps = steps.concat( gradientSteps( false, p.gradSecondPass ) );

   if ( p.bgEnabled )
      steps.push( { name: L( "Preview de fond", "Background preview" ), run: function( ctx )
      {
         var name = validId( ctx.p.bgName ) ? ctx.p.bgName : "Background";
         if ( ctx.p.bgSource == "preview" )
         {
            var rect = previewRect( ctx.p.bgPreviewId );
            bbLog( L( "Preview reprise de ", "Preview taken from " ) + ctx.p.bgPreviewId );
            var pv = ctx.target.window.createPreview( rect, name );
            ctx.previewId = ctx.target.id + "->" + pv.id;
            ctx.roi = rect;
            bbLog( format( L( "Preview %s : x %d-%d, y %d-%d", "Preview %s: x %d-%d, y %d-%d" ),
                           ctx.previewId, rect.x0, rect.x1, rect.y0, rect.y1 ) );
            return;
         }
         if ( ctx.squares != null )
            bbLog( format( L( "%d carré(s) de fond repris de la recherche sur la L", "%d background square(s) taken from the search on the L" ),
                           ctx.squares.length ) );
         else
         {
            ctx.squares = searchBackgroundSquares( ctx.target, ctx.p );
            ctx.squareSource = "RGB";
         }
         if ( ctx.squares.length < ctx.p.bgCount )
            bbLog( format( L( "%d carré(s) séparé(s) trouvé(s) sur %d demandés", "%d separate square(s) found out of %d requested" ),
                           ctx.squares.length, Math.round( ctx.p.bgCount ) ) );
         ctx.previewId = createSquarePreviews( ctx.target, ctx.squares, name );
         ctx.roi = ctx.squares[0].rect;
         bbLog( L( "Preview de référence : ", "Reference preview: " ) + ctx.previewId );
         logSquares( ctx.target, ctx.squares );
      } } );

   if ( p.bgEnabled )
      steps.push( { name: "BackgroundNeutralization", run: function( ctx )
      {
         var high = ctx.p.bnHigh;
         var target = ctx.p.bnTarget;
         var st = null;
         if ( ctx.p.bnAutoHigh || ( ctx.p.bnMode == "TargetBackground" && ctx.p.bnAutoTarget ) )
            st = previewBackgroundStats( ctx.target, ctx.roi, ctx.p.bnSigmas );
         if ( ctx.p.bnMode == "TargetBackground" && ctx.p.bnAutoTarget )
         {
            var sum = 0;
            for ( var k = 0; k < st.channels.length; ++k )
               sum += st.channels[k].median;
            target = sum / st.channels.length;
            bbLog( format( L( "Target background automatique = %.6f (moyenne des médianes de la preview)",
                              "Automatic Target background = %.6f (mean of the preview medians)" ), target ) );
         }
         if ( ctx.p.bnAutoHigh )
         {
            high = st.high;
            var names = [ "R", "G", "B" ];
            for ( var c = 0; c < st.channels.length; ++c )
            {
               var s = st.channels[c];
               bbLog( format( L( "Preview %s : médiane %.6f, sigma %.6f, médiane + %.1f sigma = %.6f, pixels retenus %.1f %%",
                               "Preview %s: median %.6f, sigma %.6f, median + %.1f sigma = %.6f, pixels kept %.1f %%" ),
                            names[c], s.median, s.sigma, ctx.p.bnSigmas, s.limit, 100 * s.kept ) );
            }
            bbLog( format( "Upper limit = %.6f", high ) );
         }
         if ( !makeBackgroundNeutralization( ctx.p, ctx.previewId, high, target ).executeOn( ctx.target ) )
            throw new Error( "BackgroundNeutralization" + L( " a échoué", " failed" ) );
      } } );

   if ( p.bxt1Enabled )
      steps.push( { name: "BlurXTerminator (Correct Only)", run: function( ctx )
      {
         if ( !makeBlurX( ctx.p, true ).executeOn( ctx.target ) )
            throw new Error( "BlurXTerminator" + L( " a échoué", " failed" ) );
      } } );

   if ( p.spccEnabled )
      steps.push( { name: "SpectrophotometricColorCalibration", run: function( ctx )
      {
         if ( !ctx.target.window.hasAstrometricSolution )
            throw new Error( L( "SPCC a besoin d'une solution astrométrique : active ImageSolver ou résous l'image avant.",
                                "SPCC needs an astrometric solution: enable ImageSolver or solve the image first." ) );
         bbLog( ctx.p.spccIcon.length > 0 ? L( "Réglages de l'icône ", "Settings of icon " ) + ctx.p.spccIcon
                                        : L( "Réglages par défaut de SPCC", "SPCC default settings" ) );
         if ( !makeSPCC( ctx.p, ctx.roi ).executeOn( ctx.target ) )
            throw new Error( "SpectrophotometricColorCalibration" + L( " a échoué", " failed" ) );
      } } );

   if ( p.bxtEnabled )
      steps.push( { name: "BlurXTerminator", run: function( ctx )
      {
         if ( !makeBlurX( ctx.p, false ).executeOn( ctx.target ) )
            throw new Error( "BlurXTerminator" + L( " a échoué", " failed" ) );
      } } );

   if ( p.sxtEnabled )
      steps.push( { name: "StarXTerminator", run: function( ctx )
      {
         keepStarsForSolution( ctx, reduce );
         var before = windowIdSet();
         if ( !makeStarX( ctx.p ).executeOn( ctx.target ) )
            throw new Error( "StarXTerminator" + L( " a échoué", " failed" ) );
         var extra = newWindows( before, ctx.target );
         if ( extra.length == 0 )
            throw new Error( L( "StarXTerminator n'a pas créé l'image des étoiles.",
                                "StarXTerminator did not create the star image." ) );
         ctx.stars = extra[0].mainView;
         ctx.stars.id = uniqueId( ctx.p.outStars );
         bbLog( L( "Image des étoiles : ", "Star image: " ) + ctx.stars.id );
      } } );

   if ( reduce )
      steps.push( reductionStep( false ) );

   if ( p.nxtEnabled )
      steps.push( { name: "NoiseXTerminator", run: function( ctx )
      {
         if ( !executeNoiseXMirrored( makeNoiseX( ctx.p ), ctx.target ) )
            throw new Error( "NoiseXTerminator" + L( " a échoué", " failed" ) );
      } } );

   return steps;
}

function buildLSteps( p, searchBg, reduce )
{
   var steps = [];

   if ( p.mgcLEnabled )
   {
      if ( p.solveEnabled )
         steps.push( solveStep( "ImageSolver (L)" ) );
      steps = steps.concat( gradientSteps( true, p.gradSecondPass ) );
   }

   if ( p.bxtLEnabled )
      steps.push( { name: "BlurXTerminator (L)", run: function( ctx )
      {
         if ( !makeBlurX( ctx.p, false ).executeOn( ctx.target ) )
            throw new Error( "BlurXTerminator (L)" + L( " a échoué", " failed" ) );
      } } );

   if ( p.sxtLEnabled )
      steps.push( { name: "StarXTerminator (L)", run: function( ctx )
      {
         keepStarsForSolution( ctx, reduce );
         var before = windowIdSet();
         if ( !makeStarXL( ctx.p ).executeOn( ctx.target ) )
            throw new Error( "StarXTerminator (L)" + L( " a échoué", " failed" ) );
         var extra = newWindows( before, ctx.target );
         for ( var i = 0; i < extra.length; ++i )
            extra[i].forceClose();
      } } );

   if ( reduce )
      steps.push( reductionStep( true ) );

   if ( p.nxtLEnabled )
      steps.push( { name: "NoiseXTerminator (L)", run: function( ctx )
      {
         if ( !executeNoiseXMirrored( makeNoiseXL( ctx.p ), ctx.target ) )
            throw new Error( "NoiseXTerminator (L)" + L( " a échoué", " failed" ) );
      } } );

   if ( searchBg )
      steps.push( { name: L( "Carrés de fond (L)", "Background squares (L)" ), run: function( ctx )
      {
         // the size of the square is given in pixels of the master
         ctx.squares = searchBackgroundSquares( ctx.target, ctx.p, reduce ? 0.5 : 1 );
         logSquares( ctx.target, ctx.squares );
      } } );

   return steps;
}

// ============================================================================
// Validation and run
// ============================================================================

function validate( p )
{
   var views = [];
   var seen = {};
   for ( var i = 0; i < CHANNELS.length; ++i )
   {
      var c = CHANNELS[i];
      var v = findView( p[c.idKey] );
      if ( v == null )
         throw new Error( L( "Aucune image choisie pour le canal ", "No image selected for channel " ) + c.key + "." );
      if ( v.isPreview )
         throw new Error( L( "Le canal " + c.key + " doit être une image principale, pas une preview.",
                             "Channel " + c.key + " must be a main view, not a preview." ) );
      if ( v.image.isColor )
         throw new Error( L( "Le canal " + c.key + " (" + v.id + ") doit être monochrome.",
                             "Channel " + c.key + " (" + v.id + ") must be monochrome." ) );
      if ( seen[v.fullId] )
         throw new Error( L( "L'image " + v.id + " est choisie pour deux canaux.",
                             "Image " + v.id + " is selected for two channels." ) );
      seen[v.fullId] = true;
      views.push( v );
   }
   for ( var j = 1; j < views.length; ++j )
      if ( views[j].image.width != views[0].image.width || views[j].image.height != views[0].image.height )
         throw new Error( L( "Les images R, G et B n'ont pas les mêmes dimensions.",
                             "The R, G and B images do not have the same dimensions." ) );

   var useL = String( p.lId ).length > 0;
   if ( useL )
   {
      var lv = findView( p.lId );
      if ( lv == null )
         throw new Error( L( "L'image L choisie (" + p.lId + ") n'est plus ouverte.",
                             "The selected L image (" + p.lId + ") is no longer open." ) );
      if ( lv.isPreview )
         throw new Error( L( "L'image L doit être une image principale, pas une preview.",
                             "The L image must be a main view, not a preview." ) );
      if ( lv.image.isColor )
         throw new Error( L( "L'image L (" + lv.id + ") doit être monochrome.",
                             "The L image (" + lv.id + ") must be monochrome." ) );
      if ( seen[lv.fullId] )
         throw new Error( L( "L'image " + lv.id + " est choisie à la fois pour L et pour un canal RGB.",
                             "Image " + lv.id + " is selected both for L and for an RGB channel." ) );
      if ( lv.image.width != views[0].image.width || lv.image.height != views[0].image.height )
         throw new Error( L( "L'image L n'a pas les mêmes dimensions que R, G et B (la combinaison LRGB serait impossible).",
                             "The L image does not have the same dimensions as R, G and B (LRGB combination would be impossible)." ) );
   }

   var names = [ [ "outStarless", L( "image sans étoiles", "starless image" ) ],
                 [ "outStars", L( "image des étoiles", "star image" ) ] ];
   if ( useL )
      names.push( [ "outStarlessL", L( "image L sans étoiles", "starless L image" ) ] );
   for ( var k = 0; k < names.length; ++k )
   {
      var name = String( p[names[k][0]] ).trim();
      if ( !validId( name ) )
         throw new Error( L( "Nom invalide pour l'" + names[k][1] + " : « " + name + " ». " +
                             "Lettres, chiffres et _ uniquement, sans chiffre au début.",
                             "Invalid name for the " + names[k][1] + ": \"" + name + "\". " +
                             "Letters, digits and _ only, not starting with a digit." ) );
      p[names[k][0]] = name;
   }
   if ( p.outStarless == p.outStars )
      throw new Error( L( "Les deux images de sortie ont le même nom.", "Both output images have the same name." ) );
   if ( useL && ( p.outStarlessL == p.outStarless || p.outStarlessL == p.outStars ) )
      throw new Error( L( "L'image L sans étoiles a le même nom qu'une autre image de sortie.",
                          "The starless L image has the same name as another output image." ) );

   if ( p.bgEnabled && p.bgSource == "preview" )
   {
      var pv = findView( p.bgPreviewId );
      if ( pv == null || !pv.isPreview )
         throw new Error( L( "Choisis une preview existante pour le fond de ciel.",
                             "Pick an existing preview for the sky background." ) );
      if ( pv.window.mainView.image.width != views[0].image.width ||
           pv.window.mainView.image.height != views[0].image.height )
         throw new Error( L( "La preview de fond appartient à une image d'une autre taille.",
                             "The background preview belongs to an image of another size." ) );
   }
   if ( !p.bgEnabled && p.spccEnabled && p.spccUseROI )
      bbLog( L( "Note : sans preview de fond, SPCC neutralise sur l'image entière.",
              "Note: without a background preview, SPCC neutralizes on the whole image." ) );
   if ( ( p.spccEnabled || p.mgcEnabled ) && !p.solveEnabled && !views[0].window.hasAstrometricSolution )
      throw new Error( L( "Le retrait de gradient et SPCC ont besoin d'une solution astrométrique : ImageSolver est désactivé et l'image R n'en a pas.",
                          "The gradient correction and SPCC need an astrometric solution: ImageSolver is disabled and the R image has none." ) );
   if ( useL && p.mgcLEnabled && !p.solveEnabled && !findView( p.lId ).window.hasAstrometricSolution )
      throw new Error( L( "Le retrait de gradient de la L a besoin d'une solution astrométrique : ImageSolver est désactivé et l'image L n'en a pas.",
                          "The gradient correction of the L needs an astrometric solution: ImageSolver is disabled and the L image has none." ) );
   if ( p.mgcEnabled || ( useL && p.mgcLEnabled ) )
   {
      var reason = gradientUnavailableReason();
      if ( reason.length > 0 )
         throw new Error( reason );
   }
}

function logStarWidths( p )
{
   var small = false;
   CHANNELS.concat( p.lId.length > 0 ? [ L_CHANNEL ] : [] ).forEach( function( c ) {
      var v = findView( p[c.idKey] ), width = measureStarWidth( v ), drizzled = isDrizzle2x( v );
      if ( width > 0 )
         bbLog( format( L( "%s : largeur des étoiles %.1f px%s", "%s: star width %.1f px%s" ), c.key, width,
                        drizzled ? " (drizzle 2x)" : "" ) );
      small = small || ( !drizzled && width > 0 && width < SMALL_STARS );
   } );
   if ( small )
      console.warningln( "<end><cbr>** " + L( "Petites étoiles : un master drizzle 2x donne un retrait plus propre.",
                                              "Small stars: a drizzle 2x master gives a cleaner star removal." ) );
}

function runPipeline( p )
{
   validate( p );
   var reduce = reductionNeeded( p );
   var steps = buildSteps( p, reduce );
   // Background squares from the L: the L line runs first and the RGB line reuses
   // its squares. Otherwise the L line runs last, as before.
   var lFirst = p.lId.length > 0 && p.bgEnabled && p.bgSource != "preview" && p.bgFromL;
   var lSteps = ( p.lId.length > 0 ) ? buildLSteps( p, lFirst, reduce ) : null;
   console.show();
   try { console.abortEnabled = true; } catch ( e ) {}
   var t0 = Date.now();
   bbLog( "<end><cbr><b>" + SCRIPT_TITLE + " " + SCRIPT_VERSION + "</b> : ChannelCombination > " +
        steps.map( function( s ) { return s.name; } ).join( " > " ) );
   if ( lSteps != null )
      bbLog( "<b>" + L( "Ligne L", "L line" ) + "</b> : " + p.lId + " > " +
           lSteps.map( function( s ) { return s.name; } ).join( " > " ) +
           ( lFirst ? L( " (avant le RGB)", " (before the RGB)" ) : "" ) );
   logStarWidths( p );
   try
   {
      // L line first when the background squares come from it: an L failure then
      // stops the run before the RGB line.
      var lRes = lFirst ? runLLine( p, lSteps ) : null;

      // 1. ChannelCombination: a new RGB window.
      bbLog( "<end><cbr><b>--- ChannelCombination</b>" );
      var before = windowIdSet();
      var t = Date.now();
      if ( !makeChannelCombination( p ).executeGlobal() )
         throw new Error( "ChannelCombination" + L( " a échoué", " failed" ) );
      var created = newWindows( before, null );
      if ( created.length == 0 )
         throw new Error( L( "ChannelCombination n'a pas créé d'image.", "ChannelCombination did not create an image." ) );
      var target = created[0].mainView;
      target.id = uniqueId( p.outStarless + "_wip" );
      created[0].show();
      bbLog( format( L( "ChannelCombination terminé en %.1f s : %s", "ChannelCombination done in %.1f s: %s" ),
                   ( Date.now() - t ) / 1000, target.id ) );
      checkAbort();

      var ctx = { p: p, target: target, roi: null, previewId: "", backgrounds: [], stars: null,
                  squares: ( lRes != null ) ? scaleSquares( lRes.squares, reduce ? 2 : 1 ) : null, squareSource: "L" };

      for ( var s = 0; s < steps.length; ++s )
      {
         bbLog( "<end><cbr><b>--- " + steps[s].name + "</b>" );
         t = Date.now();
         steps[s].run( ctx );
         bbLog( format( L( "%s terminé en %.1f s", "%s done in %.1f s" ), steps[s].name, ( Date.now() - t ) / 1000 ) );
         checkAbort();
      }

      target.id = uniqueId( p.outStarless );
      if ( ctx.squares != null )
         addSquareKeywords( target.window, ctx.squares, ctx.squareSource );

      // Auto STF at the end: starless image and background model. The star
      // image gets the STF of the starless image, not an auto STF of its own: with
      // a median of zero an auto stretch would blow up the residuals (that is what
      // StarXTerminator does when run by hand, copying the source STF).
      if ( p.autoSTF )
      {
         var list = [ target ].concat( ctx.backgrounds );
         var starlessSTF = null;
         for ( var b = 0; b < list.length; ++b )
         {
            var r = applyAutoSTF( list[b], p.stfShadowsClipping, p.stfTargetBackground );
            if ( b == 0 )
               starlessSTF = r;
            bbLog( format( L( "Auto STF sur %s : ombres %.6f, tons moyens %.6f",
                            "Auto STF on %s: shadows %.6f, midtones %.6f" ), list[b].id, r.c0, r.m ) );
         }
         if ( ctx.stars != null && starlessSTF != null )
         {
            applySTF( ctx.stars, starlessSTF.c0, starlessSTF.m );
            bbLog( L( "STF de l'image sans étoiles appliquée à ", "Starless STF applied to " ) + ctx.stars.id );
         }
      }

      if ( lRes == null && lSteps != null )
         lRes = runLLine( p, lSteps );
      var lTarget = ( lRes != null ) ? lRes.target : null;

      bbLog( format( L( "<end><cbr><b>Terminé en %.1f s : %s%s%s</b>", "<end><cbr><b>Done in %.1f s: %s%s%s</b>" ),
                   ( Date.now() - t0 ) / 1000, target.id,
                   ctx.stars != null ? " + " + ctx.stars.id : "",
                   lTarget != null ? " + " + lTarget.id : "" ) );
   }
   finally
   {
      try { console.abortEnabled = false; } catch ( e ) {}
   }
}

// L line: a copy of the L master goes through the L steps, then gets its own
// auto STF. Run after the RGB image is finished, so an L failure leaves the RGB
// results complete, except when the background squares are searched on the L:
// it then runs first. The squares found become previews and keywords of the
// starless L. Returns { target, squares }.
function runLLine( p, lSteps )
{
   bbLog( "<end><cbr><b>--- " + L( "Copie de la L", "L copy" ) + "</b>" );
   var src = findView( p.lId );
   var target = copyView( src, uniqueId( p.outStarlessL + "_wip" ) );
   target.window.show();
   bbLog( L( "Copie de ", "Copy of " ) + src.id + " : " + target.id );
   checkAbort();

   var ctx = { p: p, target: target, roi: null, previewId: "", backgrounds: [], stars: null, squares: null };
   for ( var s = 0; s < lSteps.length; ++s )
   {
      bbLog( "<end><cbr><b>--- " + lSteps[s].name + "</b>" );
      var t = Date.now();
      lSteps[s].run( ctx );
      bbLog( format( L( "%s terminé en %.1f s", "%s done in %.1f s" ), lSteps[s].name, ( Date.now() - t ) / 1000 ) );
      checkAbort();
   }

   target.id = uniqueId( p.outStarlessL );
   if ( ctx.squares != null )
   {
      var name = validId( p.bgName ) ? p.bgName : "Background";
      createSquarePreviews( target, ctx.squares, name );
      addSquareKeywords( target.window, ctx.squares, "L" );
   }

   if ( p.autoSTF )
   {
      var list = [ target ].concat( ctx.backgrounds );
      for ( var b = 0; b < list.length; ++b )
      {
         var r = applyAutoSTF( list[b], p.stfShadowsClipping, p.stfTargetBackground );
         bbLog( format( L( "Auto STF sur %s : ombres %.6f, tons moyens %.6f",
                         "Auto STF on %s: shadows %.6f, midtones %.6f" ), list[b].id, r.c0, r.m ) );
      }
   }
   return { target: target, squares: ctx.squares };
}

// ============================================================================
// Tooltips
// ============================================================================

function tips()
{
   return {
      viewL: L( "<p>Optionnel. Master linéaire monochrome de luminance, avec étoiles, recadré comme R, G et B. " +
                "Il suit sa propre ligne, sur une copie : retrait de gradient, BlurXTerminator, StarXTerminator (sans étoiles, " +
                "les étoiles viennent du RGB) et NoiseXTerminator, avec les réglages de ces outils. Ni " +
                "neutralisation du fond, ni calibration des couleurs. Choisis « No View Selected » pour ne pas " +
                "traiter de L.</p>",
                "<p>Optional. Linear monochrome luminance master, with stars, cropped like R, G and B. It follows " +
                "its own line, on a copy: gradient correction, BlurXTerminator, StarXTerminator (starless only, the stars " +
                "come from the RGB) and NoiseXTerminator, with the settings of those tools. No background " +
                "neutralization, no color calibration. Pick \"No View Selected\" to process no L.</p>" ),
      outStarlessL: L( "<p>Identifiant de l'image L sans étoiles, linéaire. Un suffixe _1, _2... est ajouté si le " +
                       "nom existe déjà.</p>",
                       "<p>Identifier of the linear starless L image. A _1, _2... suffix is added if the name " +
                       "already exists.</p>" ),
      lColumn: L( "<p>Étapes de la L, utilisées seulement quand une image L est choisie. Les réglages des outils sont " +
                  "ceux du RGB (groupes du mode avancé).</p>",
                  "<p>Steps of the L line, used only when an L image is selected. The tool settings are the RGB ones " +
                  "(advanced mode groups).</p>" ),
      nxtL: L( "<p>Réduction de bruit sur la L sans étoiles. Mêmes réglages que le groupe " +
               "NoiseXTerminator ; la séparation couleur ne s'applique pas à une image monochrome (valeurs " +
               "d'intensité utilisées quand elle est cochée).</p>",
               "<p>Noise reduction on the starless L. Same settings as the NoiseXTerminator " +
               "group; color separation does not apply to a monochrome image (the intensity values are used " +
               "when it is checked).</p>" ),
      view: L( "<p>Master linéaire monochrome du canal, avec étoiles, déjà recadré sur la zone commune.</p>",
               "<p>Linear monochrome master of the channel, with stars, already cropped to the common area.</p>" ),
      outStarless: L( "<p>Identifiant de l'image RGB sans étoiles. Un suffixe _1, _2... est ajouté si le nom existe déjà.</p>",
                      "<p>Identifier of the starless RGB image. A _1, _2... suffix is added if the name already exists.</p>" ),
      outStars: L( "<p>Identifiant de l'image des étoiles, linéaire, produite par StarXTerminator.</p>",
                   "<p>Identifier of the linear star image produced by StarXTerminator.</p>" ),
      advanced: L( "<p>Affiche les réglages principaux de chaque outil, nommés comme dans les outils.</p>",
                   "<p>Shows the main settings of each tool, named as in the tools.</p>" ),
      mgc: L( "<p>Retrait de gradient : SpectrophotometricFluxCalibration, puis MultiscaleGradientCorrection avec la base " +
              "MARS comme référence du ciel. Demande une solution astrométrique, les fichiers MARS déclarés dans " +
              "MultiscaleGradientCorrection et une base Gaia spectrophotométrique locale.</p>",
              "<p>Gradient correction: SpectrophotometricFluxCalibration, then MultiscaleGradientCorrection with the MARS " +
              "database as the sky reference. Needs an astrometric solution, the MARS files selected in " +
              "MultiscaleGradientCorrection and a local Gaia spectrophotometric database.</p>" ),
      mgcScale: L( "<p>Gradient scale du process, en pixels : taille des gradients corrigés. Plus petit : le modèle suit des " +
                   "variations plus fines, au risque de toucher aux nébulosités étendues. Plus grand : seuls les " +
                   "gradients les plus larges sont corrigés.</p>",
                   "<p>Gradient scale of the process, in pixels: size of the corrected gradients. Smaller: the model follows " +
                   "finer variations and may affect extended nebulosity. Larger: only the widest gradients are corrected.</p>" ),
      mgcSeparation: L( "<p>Structure separation du process.</p>", "<p>Structure separation of the process.</p>" ),
      mgcSmoothness: L( "<p>Model smoothness du process : lissage du modèle de gradient.</p>",
                        "<p>Model smoothness of the process: smoothing of the gradient model.</p>" ),
      mgcEdge: L( "<p>Edge correction du process : correction des bords de l'image.</p>",
                  "<p>Edge correction of the process: correction of the image borders.</p>" ),
      mgcShowModel: L( "<p>Affiche le modèle de gradient calculé (fenêtre Background_&lt;nom&gt;).</p>",
                       "<p>Shows the computed gradient model (Background_&lt;name&gt; window).</p>" ),
      spfcFilterL: L( "<p>Filtre utilisé pour la L, lu dans la base de filtres de PixInsight. Il sert à la calibration du " +
                      "flux avant le retrait de gradient. « (icône ou défaut) » garde le filtre par défaut du process. Les " +
                      "filtres R, G, B et le capteur sont ceux du groupe SPCC.</p>",
                      "<p>Filter of the L master, read from the PixInsight filter database. It is used by the flux " +
                      "calibration before the gradient correction. \"(icon or default)\" keeps the default filter of the process. " +
                      "The R, G, B filters and the sensor are those of the SPCC group.</p>" ),
      bg: L( "<p>Crée une preview sur une zone de fond de ciel propre de l'image RGB, puis l'utilise comme " +
             "référence de BackgroundNeutralization et comme région de neutralisation de SPCC. À faire après " +
             "le retrait de gradient, sinon la recherche s'arrête sur la zone la moins dégradée plutôt que " +
             "sur le vrai fond.</p>",
             "<p>Creates a preview on a clean sky area of the RGB image, then uses it as the " +
             "BackgroundNeutralization reference and as the SPCC neutralization region. Run it after the " +
             "gradient removal, otherwise the search settles on the least degraded area rather than on the " +
             "true background.</p>" ),
      bgAuto: L( "<p>Le script choisit lui-même une zone de ciel propre.</p>",
                 "<p>The script picks a clean patch of sky by itself.</p>" ),
      bgPreview: L( "<p>Reprend le rectangle d'une preview déjà posée sur une des images d'entrée (ou sur toute image " +
                    "de même taille).</p>",
                    "<p>Takes the rectangle of a preview already placed on one of the input images (or on any image " +
                    "of the same size).</p>" ),
      bgName: L( "<p>Identifiant de la preview créée sur l'image RGB.</p>",
                 "<p>Identifier of the preview created on the RGB image.</p>" ),
      bgSize: L( "<p>Côté du carré de fond, en pixels.</p>", "<p>Side of the background square, in pixels.</p>" ),
      bgCheckSize: L( "<p>Vérifie que le carré n'est pas trop grand pour le champ. S'il l'est, le script propose une taille plus petite ; " +
                      "sans réponse, il garde la taille réglée.</p>",
                      "<p>Checks that the square is not too large for the field. When it is, the script offers a smaller size; " +
                      "without an answer, it keeps the size set here.</p>" ),
      bgCount: L( "<p>Nombre de carrés de fond. Chacun devient une preview et un mot-clé FITS (BGSQ1, BGSQ2...). Le premier sert de référence.</p>",
                  "<p>Number of background squares. Each one becomes a preview and a FITS keyword (BGSQ1, BGSQ2...). The first one is the reference.</p>" ),
      bgFromL: L( "<p>Avec une image L, elle est traitée en premier et sert à choisir les carrés de fond du RGB.</p>",
                  "<p>With an L image, it is processed first and used to choose the background squares of the RGB.</p>" ),
      bgMargin: L( "<p>Bord de l'image exclu de la recherche, en pourcentage de la largeur et de la hauteur " +
                   "(artefacts de bord d'empilement).</p>",
                   "<p>Image border excluded from the search, in percent of width and height (stacking edge " +
                   "artifacts).</p>" ),
      bgWeight: L( "<p>Plus haut : les zones texturées ou étoilées sont davantage évitées.</p>",
                   "<p>Higher: textured or starry areas are avoided more.</p>" ),
      bn: L( "<p>Réglages de BackgroundNeutralization, nommés comme dans le process.</p>",
             "<p>BackgroundNeutralization settings, named as in the process.</p>" ),
      bnMode: L( "<p>Working mode du process. Rescale as needed (défaut) : remise à l'échelle seulement si la " +
                 "neutralisation sort de la plage. Target background : impose la moyenne du fond RGB à la valeur " +
                 "Target background par une transformation additive. Rescale : remise à l'échelle systématique " +
                 "(multiplicative, niveau de fond non maîtrisé). Truncate : écrêtage des valeurs hors plage.</p>",
                 "<p>Process Working mode. Rescale as needed (default): rescales only when neutralization produces " +
                 "out-of-range values. Target background: forces the mean RGB background to the Target background " +
                 "value with an additive transformation. Rescale: always rescales (multiplicative, background level " +
                 "not controlled). Truncate: clips out-of-range values.</p>" ),
      bnTarget: L( "<p>Niveau moyen de fond imposé, utilisé seulement en mode Target background.</p>",
                   "<p>Imposed mean background level, used in Target background mode only.</p>" ),
      bnAutoTarget: L( "<p>L'image garde son niveau de fond. Décoché : la valeur Target background saisie.</p>",
                       "<p>The image keeps its background level. Unchecked: the typed Target background.</p>" ),
      bnAutoHigh: L( "<p>Upper limit réglé d'après la preview de fond. Décoché : la valeur Upper limit saisie.</p>",
                     "<p>Upper limit set from the background preview. Unchecked: the typed Upper limit.</p>" ),
      spccFilters: L( "<p>Filtres et courbe de rendement quantique du capteur, lus dans la base de filtres de PixInsight " +
                      "(celle de FilterManager et de SPCC). Ils servent à SPCC et à la calibration du flux avant le retrait de gradient. « (icône ou défaut) » laisse la valeur de l'icône de " +
                      "process ou le défaut de SPCC.</p>",
                      "<p>Filters and sensor quantum efficiency curve, read from the PixInsight filter database (the " +
                      "one FilterManager and SPCC use). Used by SPCC and by the flux calibration before the gradient correction. \"(icon or default)\" keeps the value of the process icon " +
                      "or the SPCC default.</p>" ),
      bxt1: L( "<p>Passe BlurXTerminator en Correct Only avant SPCC, pour corriger " +
               "les étoiles sans les affiner.</p>",
               "<p>BlurXTerminator pass in Correct Only mode before SPCC, to correct the stars " +
               "without sharpening them.</p>" ),
      solve: L( "<p>Résolution astrométrique par le script ImageSolver de PixInsight, à partir des métadonnées de " +
                "l'image (focale, taille de pixel, coordonnées). Sautée si l'image RGB a déjà une solution, " +
                "héritée des masters. Le catalogue est celui réglé dans ImageSolver ; en mode automatique sans base " +
                "Gaia DR4 ou DR3 locale, une base Gaia DR4/SP ou DR3/SP locale sert avant le catalogue en ligne.</p>",
                "<p>Plate solving with the PixInsight ImageSolver script, from the image metadata (focal length, " +
                "pixel size, coordinates). By default the image is solved even when it already inherits a " +
                "solution from the masters (advanced mode checkbox). The catalog is the one set in ImageSolver; with " +
                "the automatic catalog and no local Gaia DR4 or DR3 database, a local Gaia DR4/SP or DR3/SP database " +
                "is used before the online catalog.</p>" ),
      solveForce: L( "<p>Résout même si l'image a déjà une solution astrométrique.</p>",
                     "<p>Solves even when the image already has an astrometric solution.</p>" ),
      solveDistortion: L( "<p>Distortion correction d'ImageSolver (splines), recommandée avec des optiques " +
                          "grand champ.</p>",
                          "<p>ImageSolver Distortion correction (splines), recommended with wide-field optics.</p>" ),
      spcc: L( "<p>SpectrophotometricColorCalibration. Les courbes de filtres, le capteur, la référence de blanc " +
               "et le catalogue viennent de l'icône de process choisie ; le script ne règle que la " +
               "neutralisation du fond.</p>",
               "<p>SpectrophotometricColorCalibration. Filter curves, sensor, white reference and catalog come " +
               "from the chosen process icon; the script only sets the background neutralization.</p>" ),
      spccIcon: L( "<p>Icône de process SPCC présente sur le bureau PixInsight, réglée pour tes filtres et ton " +
                   "capteur. Sans icône, SPCC tourne avec ses réglages par défaut.</p>",
                   "<p>SPCC process icon present on the PixInsight workspace, set up for your filters and " +
                   "sensor. Without an icon, SPCC runs with its default settings.</p>" ),
      spccNeutralize: L( "<p>Background neutralization de SPCC.</p>", "<p>SPCC Background neutralization.</p>" ),
      spccUseROI: L( "<p>Neutralise sur le rectangle de la preview de fond (Region of interest de SPCC) plutôt " +
                     "que sur l'image entière.</p>",
                     "<p>Neutralizes on the background preview rectangle (SPCC Region of interest) rather than " +
                     "on the whole image.</p>" ),
      spccGraphs: L( "<p>Generate graphs de SPCC.</p>", "<p>SPCC Generate graphs.</p>" ),
      bxtPSFDiameter: L( "<p>En pixels. Utilisé seulement si Automatic PSF est décoché.</p>",
                         "<p>In pixels. Used only when Automatic PSF is unchecked.</p>" ),
      sxtUnscreen: L( "<p>Réservé aux images étirées : RC Astro recommande de ne pas l'utiliser sur une image " +
                      "linéaire.</p>",
                      "<p>For stretched images only: RC Astro recommends not using it on a linear image.</p>" ),
      nxt: L( "<p>Réduction de bruit sur l'image sans étoiles, en fin de pipeline. Décochée par défaut : beaucoup " +
              "préfèrent la placer plus tard, après l'étirement.</p>",
              "<p>Noise reduction on the starless image, at the end of the pipeline. Unchecked by default: many " +
              "prefer to run it later, after stretching.</p>" ),
      nxtFrequencyScale: L( "<p>En pixels : échelle qui sépare hautes et basses fréquences.</p>",
                            "<p>In pixels: scale separating high and low frequencies.</p>" ),
      drizzle: L( "<p><b>Uniquement si tes masters sont déjà en drizzle 2x.</b> Les étoiles sont retirées en 2x, puis les " +
                  "images sont ramenées en 1x. Les résultats ont donc les dimensions d'un master normal.</p>" +
                  "<p>Les masters drizzle 2x sont reconnus grâce à leur historique PixInsight. Tous les masters choisis " +
                  "doivent l'être.</p>",
                  "<p><b>Only when your masters are already drizzle 2x.</b> The stars are removed at 2x, then the images are " +
                  "brought back to 1x. The results have the dimensions of a normal master.</p>" +
                  "<p>Drizzle 2x masters are recognized from their PixInsight history. All the selected masters must be " +
                  "drizzle 2x.</p>" ),
      secondPass: L( "<p>À cocher si une pente reste visible dans le fond de ciel. Compare avec le résultat normal : cette passe " +
                     "peut aussi retirer un peu de nébulosité ou de poussière très étendue.</p>",
                     "<p>Check it when a slope remains visible in the sky background. Compare with the normal result: this pass " +
                     "may also remove some very extended nebulosity or dust.</p>" ),
      autoSTF: L( "<p>Applique une STF automatique (liée) à l'image sans étoiles et au modèle de fond, en fin de " +
                  "pipeline. L'image des étoiles reçoit la STF de l'image sans étoiles (une auto STF à part n'a " +
                  "pas de sens sur une image de médiane nulle). Affichage seulement : les pixels ne sont pas " +
                  "modifiés.</p>",
                  "<p>Applies a linked automatic STF to the starless image and to the background model, at the " +
                  "end of the pipeline. The star image gets the STF of the starless image (an auto STF of its " +
                  "own makes no sense on a zero-median image). Display only: pixels are not changed.</p>" ),
      stfShadowsClipping: L( "<p>Écrêtage des ombres, en MAD normalisées sous la médiane. Plus négatif = fond plus " +
                             "clair.</p>",
                             "<p>Shadows clipping, in normalized MAD units below the median. More negative = " +
                             "brighter background.</p>" ),
      stfTargetBackground: L( "<p>Niveau visé pour la médiane du fond à l'écran (0 à 1).</p>",
                              "<p>Target screen level for the background median (0 to 1).</p>" ),
      lang: L( "<p>Langue de l'interface. Le dialogue se rouvre aussitôt dans la langue choisie, en gardant les " +
               "réglages. Le choix est mémorisé.</p>",
               "<p>Interface language. The dialog reopens right away in the chosen language, keeping the " +
               "settings. The choice is remembered.</p>" ),
      newInstance: L( "<p>Glisser sur le bureau pour créer une icône de process avec tous les réglages et le nom " +
                      "des images. Un double-clic sur l'icône rouvre ce dialogue avec ces réglages.</p>",
                      "<p>Drag to the workspace to create a process icon with all settings and image names. " +
                      "Double-clicking the icon reopens this dialog with these settings.</p>" ),
      reset: L( "<p>Remet tous les réglages à leurs valeurs par défaut (les images choisies sont conservées).</p>",
                "<p>Restores all settings to their default values (the selected images are kept).</p>" ),
      run: L( "<p>Lance le pipeline.</p>", "<p>Runs the pipeline.</p>" )
   };
}

// ============================================================================
// Dialog
// ============================================================================

var BBDialog = class extends Dialog {
constructor()
{
   super();
   // Return must validate the edit boxes, not run a button of the dialog.
   this.autoDefaultButton = false;
   var self = this;
   var T = tips();
   this.windowTitle = SCRIPT_TITLE + " " + SCRIPT_VERSION;
   this.relaunch = false;
   this.runRequested = false;

   var lw = this.font.width( "Denoise HF intensity:" ) + 12;
   var outWidth = this.font.width( "StarlessRGB_00000" ) + 16;

   this.numerics = {};
   this.checks = {};

   // Scrollable area holding all the groups: the dialog stays on screen whatever
   // the number of advanced groups shown.
   // Manual scrolling: the content control is laid out at its natural size
   // inside the viewport and moved up by the scroll position; the vertical range
   // is the overflow of the content over the visible area.
   this.scrollBox = new ScrollBox( this );
   this.scrollBox.autoScroll = false;
   this.scrollBox.horizontalScrollBarVisible = false;
   this.scrollBox.verticalScrollBarVisible = true;
   this.scrollBox.setScaledMinHeight( 520 );
   this.content = new Control( this.scrollBox.viewport );
   // The viewport of a ScrollBox is painted with the theme's dark base colour,
   // which made the group titles and labels hard to read: give the viewport
   // and the scrolled content the dialog's own background colour.
   this.scrollBox.viewport.backgroundColor = this.backgroundColor;
   this.content.backgroundColor = this.backgroundColor;
   this.content.sizer = new VerticalSizer;
   this.content.sizer.margin = 2;
   this.content.sizer.spacing = 8;
   this.scrollBox.onVerticalScrollPosUpdated = function( pos )
   {
      self.content.move( 0, -pos );
   };
   this.scrollBox.viewport.onResize = function()
   {
      self.updateScrollRange();
   };

   function makeGroup( title )
   {
      var g = new GroupBox( self.content );
      g.title = title;
      g.sizer = new VerticalSizer;
      g.sizer.margin = 6;
      g.sizer.spacing = 4;
      return g;
   }

   function makeCheck( parent, key, text, tip )
   {
      var c = new CheckBox( parent );
      c.text = text;
      if ( tip ) c.toolTip = tip;
      c.onCheck = function( checked )
      {
         TP[key] = checked;
         self.refresh();
      };
      self.checks[key] = c;
      return c;
   }

   function makeNumeric( parent, key, label, min, max, prec, tip )
   {
      var nc = new NumericControl( parent );
      nc.label.text = label;
      nc.label.minWidth = lw;
      nc.setReal( true );
      nc.setRange( min, max );
      nc.setPrecision( prec );
      nc.slider.setRange( 0, 1000 );
      nc.slider.minWidth = 200;
      if ( tip ) nc.toolTip = tip;
      nc.onValueUpdated = function( v ) { TP[key] = v; };
      self.numerics[key] = nc;
      return nc;
   }

   function makeLabel( parent, text, tip )
   {
      var l = new Label( parent );
      l.text = text;
      l.minWidth = lw;
      l.textAlignment = TextAlignment.Right | TextAlignment.VertCenter;
      if ( tip ) l.toolTip = tip;
      return l;
   }

   function labelledRow( parent, text, control, tip )
   {
      var s = new HorizontalSizer;
      s.spacing = 4;
      s.add( makeLabel( parent, text, tip ) );
      s.add( control );
      s.addStretch();
      return s;
   }

   // --- Help ------------------------------------------------------------------
   this.helpLabel = new Label( this );
   this.helpLabel.wordWrapping = true;
   this.helpLabel.useRichText = true;
   this.helpLabel.text = L(
      "<p><b>" + SCRIPT_TITLE + "</b> : choisis les masters R, G et B. Le script assemble l'image RGB, retire le " +
      "gradient, pose une preview sur le fond de ciel, neutralise et calibre les couleurs (SPCC), puis sépare " +
      "les étoiles. Une L, optionnelle, suit sa propre ligne et donne une L sans étoiles à part. Les masters " +
      "restent intacts. Le mode avancé donne accès aux réglages de chaque outil, " +
      "nommés comme dans les outils eux-mêmes.</p>",
      "<p><b>" + SCRIPT_TITLE + "</b>: pick the R, G and B masters. The script builds the RGB image, removes the " +
      "gradient, places a preview on the sky background, neutralizes and calibrates the colors (SPCC), then " +
      "separates the stars. An optional L follows its own line and gives a separate starless L. The masters " +
      "stay untouched. Advanced mode gives access to the settings of each " +
      "tool, named as in the tools themselves.</p>" );

   // --- Images ----------------------------------------------------------------
   this.imagesGroup = makeGroup( L( "Images", "Images" ) );
   this.rows = [];
   var taken = {};
   for ( var i = 0; i < CHANNELS.length; ++i )
   {
      var c = CHANNELS[i];
      var row = { channel: c };

      row.label = new Label( this.imagesGroup );
      row.label.text = c.key + " :";
      row.label.minWidth = this.font.width( "B :" ) + 8;
      row.label.textAlignment = TextAlignment.Right | TextAlignment.VertCenter;

      row.list = new ViewList( this.imagesGroup );
      row.list.getMainViews();
      row.list.minWidth = 300;
      row.list.toolTip = T.view;
      var v = findView( TP[c.idKey] );
      if ( v == null )
      {
         v = guessView( c, taken );
         TP[c.idKey] = v != null ? v.id : "";
      }
      if ( v != null )
      {
         taken[v.id] = true;
         row.list.currentView = v;
      }
      row.list.onViewSelected = ( function( key ) {
         return function( view )
         {
            TP[key] = ( view != null && !view.isNull ) ? view.id : "";
            self.updateMasterInfo();
         };
      } )( c.idKey );

      var rs = new HorizontalSizer;
      rs.spacing = 6;
      rs.add( row.label );
      rs.add( row.list, 100 );
      this.imagesGroup.sizer.add( rs );
      this.rows.push( row );
   }

   // Optional L master.
   this.lLabel = new Label( this.imagesGroup );
   this.lLabel.text = L_CHANNEL.key + " :";
   this.lLabel.minWidth = this.font.width( "B :" ) + 8;
   this.lLabel.textAlignment = TextAlignment.Right | TextAlignment.VertCenter;
   this.lList = new ViewList( this.imagesGroup );
   this.lList.getMainViews();
   this.lList.minWidth = 300;
   this.lList.toolTip = T.viewL;
   var lv = findView( TP.lId );
   if ( lv == null || lv.isPreview || lv.image.isColor )
   {
      lv = guessView( L_CHANNEL, taken );
      TP.lId = lv != null ? lv.id : "";
   }
   if ( lv != null )
      this.lList.currentView = lv;
   this.lList.onViewSelected = function( view )
   {
      TP.lId = ( view != null && !view.isNull ) ? view.id : "";
      self.refresh();
      self.updateMasterInfo();
   };
   var lRow = new HorizontalSizer;
   lRow.spacing = 6;
   lRow.add( this.lLabel );
   lRow.add( this.lList, 100 );
   this.imagesGroup.sizer.add( lRow );
   this.masterInfo = {};
   this.masterLabel = new Label( this.imagesGroup );
   this.masterLabel.useRichText = true;
   this.masterLabel.wordWrapping = true;
   this.imagesGroup.sizer.add( this.masterLabel );

   this.outStarless = new Edit( this.imagesGroup );
   this.outStarless.minWidth = outWidth;
   this.outStarless.toolTip = T.outStarless;
   this.outStarless.onTextUpdated = function( text ) { TP.outStarless = text; };
   this.outStars = new Edit( this.imagesGroup );
   this.outStars.minWidth = outWidth;
   this.outStars.toolTip = T.outStars;
   this.outStars.onTextUpdated = function( text ) { TP.outStars = text; };
   var outRow = new HorizontalSizer;
   outRow.spacing = 6;
   outRow.add( makeLabel( this.imagesGroup, L( "Sans étoiles :", "Starless:" ), T.outStarless ) );
   outRow.add( this.outStarless );
   outRow.addSpacing( 12 );
   outRow.add( makeLabel( this.imagesGroup, L( "Étoiles :", "Stars:" ), T.outStars ) );
   outRow.add( this.outStars );
   outRow.addStretch();
   this.imagesGroup.sizer.addSpacing( 4 );
   this.imagesGroup.sizer.add( outRow );
   this.outStarlessL = new Edit( this.imagesGroup );
   this.outStarlessL.minWidth = outWidth;
   this.outStarlessL.toolTip = T.outStarlessL;
   this.outStarlessL.onTextUpdated = function( text ) { TP.outStarlessL = text; };
   var outLRow = new HorizontalSizer;
   outLRow.spacing = 6;
   outLRow.add( makeLabel( this.imagesGroup, L( "L sans étoiles :", "Starless L:" ), T.outStarlessL ) );
   outLRow.add( this.outStarlessL );
   outLRow.addStretch();
   this.imagesGroup.sizer.add( outLRow );

   // --- Pipeline --------------------------------------------------------------
   this.pipeGroup = makeGroup( L( "Pipeline", "Pipeline" ) );
   var pg = this.pipeGroup;
   function columnTitle( text, tip )
   {
      var t = new Label( pg );
      t.useRichText = true;
      t.text = "<b>" + text + "</b>";
      if ( tip ) t.toolTip = tip;
      return t;
   }
   var rgbCol = new VerticalSizer;
   rgbCol.spacing = 4;
   rgbCol.add( columnTitle( "RGB" ) );
   rgbCol.add( makeCheck( pg, "solveEnabled", "ImageSolver", T.solve ) );
   rgbCol.add( makeCheck( pg, "mgcEnabled", L( "Retrait de gradient (SPFC + MGC)", "Gradient correction (SPFC + MGC)" ), T.mgc ) );
   rgbCol.add( makeCheck( pg, "bgEnabled",
      L( "Preview de fond + BackgroundNeutralization", "Background preview + BackgroundNeutralization" ), T.bg ) );
   rgbCol.add( makeCheck( pg, "bxt1Enabled", "BlurXTerminator (Correct Only)", T.bxt1 ) );
   rgbCol.add( makeCheck( pg, "spccEnabled", "SpectrophotometricColorCalibration", T.spcc ) );
   rgbCol.add( makeCheck( pg, "bxtEnabled", "BlurXTerminator" ) );
   rgbCol.add( makeCheck( pg, "sxtEnabled", L( "StarXTerminator : sans étoiles + étoiles", "StarXTerminator: starless + stars" ) ) );
   rgbCol.add( makeCheck( pg, "nxtEnabled", "NoiseXTerminator", T.nxt ) );
   rgbCol.addStretch();
   var lCol = new VerticalSizer;
   lCol.spacing = 4;
   lCol.add( columnTitle( "L", T.lColumn ) );
   lCol.add( makeCheck( pg, "mgcLEnabled", L( "Retrait de gradient (SPFC + MGC)", "Gradient correction (SPFC + MGC)" ), T.mgc ) );
   lCol.add( makeCheck( pg, "bxtLEnabled", "BlurXTerminator", T.lColumn ) );
   lCol.add( makeCheck( pg, "sxtLEnabled", L( "StarXTerminator : sans étoiles", "StarXTerminator: starless only" ), T.lColumn ) );
   lCol.add( makeCheck( pg, "nxtLEnabled", "NoiseXTerminator", T.nxtL ) );
   lCol.addStretch();
   var cols = new HorizontalSizer;
   cols.spacing = 24;
   cols.add( rgbCol );
   cols.add( lCol );
   cols.addStretch();
   pg.sizer.add( cols );
   pg.sizer.addSpacing( 6 );
   var drizzleCheck = makeCheck( pg, "drizzleReduce",
      L( "Masters déjà en drizzle 2x : étoiles retirées en 2x, résultats en 1x",
         "Masters already drizzle 2x: stars removed at 2x, results at 1x" ), T.drizzle );
   var boldFont = drizzleCheck.font;
   boldFont.bold = true;
   drizzleCheck.font = boldFont;
   pg.sizer.add( drizzleCheck );
   pg.sizer.add( makeCheck( pg, "gradSecondPass",
      L( "Seconde passe de gradient (GradientCorrection)", "Second gradient pass (GradientCorrection)" ), T.secondPass ) );
   this.pipeGroup.sizer.add( makeCheck( this.pipeGroup, "autoSTF",
      L( "Auto STF en fin de pipeline", "Auto STF at the end of the pipeline" ), T.autoSTF ) );
   this.pipeGroup.sizer.addSpacing( 6 );
   this.pipeGroup.sizer.add( makeCheck( this.pipeGroup, "advanced", L( "Mode avancé", "Advanced mode" ), T.advanced ) );

   // --- Background preview (always visible: the source choice matters) -------
   this.bgGroup = makeGroup( L( "Fond de ciel", "Sky background" ) );
   this.bgAuto = new RadioButton( this.bgGroup );
   this.bgAuto.text = L( "Recherche automatique", "Automatic search" );
   this.bgAuto.toolTip = T.bgAuto;
   this.bgAuto.onCheck = function( on ) { if ( on ) { TP.bgSource = "auto"; self.refresh(); } };
   this.bgFromPreview = new RadioButton( this.bgGroup );
   this.bgFromPreview.text = L( "Preview existante :", "Existing preview:" );
   this.bgFromPreview.toolTip = T.bgPreview;
   this.bgFromPreview.onCheck = function( on ) { if ( on ) { TP.bgSource = "preview"; self.refresh(); } };
   this.bgPreviewList = new ViewList( this.bgGroup );
   this.bgPreviewList.getPreviews();
   this.bgPreviewList.minWidth = 260;
   this.bgPreviewList.toolTip = T.bgPreview;
   var pv = findView( TP.bgPreviewId );
   if ( pv != null && pv.isPreview )
      this.bgPreviewList.currentView = pv;
   this.bgPreviewList.onViewSelected = function( view )
   {
      TP.bgPreviewId = ( view != null && !view.isNull ) ? view.fullId : "";
   };
   var bgRow = new HorizontalSizer;
   bgRow.spacing = 8;
   bgRow.add( this.bgAuto );
   bgRow.add( this.bgFromPreview );
   bgRow.add( this.bgPreviewList, 100 );
   this.bgGroup.sizer.add( bgRow );
   this.bgGroup.sizer.add( makeCheck( this.bgGroup, "bgFromL",
      L( "Chercher les carrés sur la L (ligne L en premier)", "Search the squares on the L (L line first)" ), T.bgFromL ) );

   // --- Advanced: ImageSolver -------------------------------------------------
   this.solveGroup = makeGroup( "ImageSolver" );
   this.solveGroup.sizer.add( makeCheck( this.solveGroup, "solveForce",
      L( "Résoudre même si déjà résolue", "Solve even when already solved" ), T.solveForce ) );
   this.solveGroup.sizer.add( makeCheck( this.solveGroup, "solveDistortion", "Distortion correction", T.solveDistortion ) );

   // --- Advanced: gradient correction -----------------------------------------
   this.mgcGroup = makeGroup( "MultiscaleGradientCorrection" );
   this.mgcScale = new ComboBox( this.mgcGroup );
   for ( var g = 0; g < MGC_SCALES.length; ++g )
      this.mgcScale.addItem( String( MGC_SCALES[g] ) );
   this.mgcScale.toolTip = T.mgcScale;
   this.mgcScale.onItemSelected = function( index ) { TP.mgcScale = MGC_SCALES[index]; };
   this.mgcGroup.sizer.add( labelledRow( this.mgcGroup, "Gradient scale:", this.mgcScale, T.mgcScale ) );
   this.mgcGroup.sizer.add( makeNumeric( this.mgcGroup, "mgcSeparation", "Structure separation:", 1, 5, 0, T.mgcSeparation ) );
   this.mgcGroup.sizer.add( makeNumeric( this.mgcGroup, "mgcSmoothness", "Model smoothness:", 0, 10, 2, T.mgcSmoothness ) );
   this.mgcGroup.sizer.add( makeCheck( this.mgcGroup, "mgcEdgeCorrection", "Edge correction", T.mgcEdge ) );
   this.mgcGroup.sizer.add( makeNumeric( this.mgcGroup, "mgcEdgeAggressiveness", "Edge aggressiveness:", 1, 3, 0, T.mgcEdge ) );
   this.mgcGroup.sizer.add( makeCheck( this.mgcGroup, "mgcShowModel", "Show gradient model", T.mgcShowModel ) );

   // --- Advanced: background search + BackgroundNeutralization ----------------
   this.bgAdvGroup = makeGroup( L( "Preview de fond + BackgroundNeutralization", "Background preview + BackgroundNeutralization" ) );
   this.bgName = new Edit( this.bgAdvGroup );
   this.bgName.minWidth = outWidth;
   this.bgName.toolTip = T.bgName;
   this.bgName.onTextUpdated = function( text ) { TP.bgName = text; };
   this.bgAdvGroup.sizer.add( labelledRow( this.bgAdvGroup, L( "Nom de la preview :", "Preview name:" ), this.bgName, T.bgName ) );
   this.bgAdvGroup.sizer.add( makeNumeric( this.bgAdvGroup, "bgSize", L( "Taille du carré (px) :", "Square size (px):" ), 16, 1000, 0, T.bgSize ) );
   this.bgAdvGroup.sizer.add( makeCheck( this.bgAdvGroup, "bgCheckSize",
      L( "Vérifier la taille du carré", "Check the square size" ), T.bgCheckSize ) );
   this.bgAdvGroup.sizer.add( makeNumeric( this.bgAdvGroup, "bgMargin", L( "Marge de bord (%) :", "Border margin (%):" ), 0, 25, 1, T.bgMargin ) );
   this.bgAdvGroup.sizer.add( makeNumeric( this.bgAdvGroup, "bgWeight", L( "Poids structure :", "Structure weight:" ), 0, 5, 2, T.bgWeight ) );
   this.bgAdvGroup.sizer.add( makeNumeric( this.bgAdvGroup, "bgCount", L( "Nombre de carrés :", "Number of squares:" ), 1, 8, 0, T.bgCount ) );
   this.bgAdvGroup.sizer.addSpacing( 4 );
   this.bgAdvGroup.sizer.add( makeNumeric( this.bgAdvGroup, "bnLow", "Lower limit:", 0, 1, 7, T.bn ) );
   this.bgAdvGroup.sizer.add( makeCheck( this.bgAdvGroup, "bnAutoHigh",
      L( "Upper limit automatique (statistiques de la preview)", "Automatic Upper limit (preview statistics)" ), T.bnAutoHigh ) );
   this.bgAdvGroup.sizer.add( makeNumeric( this.bgAdvGroup, "bnSigmas",
      L( "Sigmas au-dessus de la médiane :", "Sigmas above the median:" ), 0.5, 10, 1, T.bnAutoHigh ) );
   this.bgAdvGroup.sizer.add( makeNumeric( this.bgAdvGroup, "bnHigh", "Upper limit:", 0, 1, 7, T.bn ) );
   this.bnMode = new ComboBox( this.bgAdvGroup );
   this.bnModeIds = [ "TargetBackground", "Rescale", "RescaleAsNeeded", "Truncate" ];
   this.bnMode.addItem( "Target background" );
   this.bnMode.addItem( "Rescale" );
   this.bnMode.addItem( "Rescale as needed" );
   this.bnMode.addItem( "Truncate" );
   this.bnMode.toolTip = T.bnMode;
   this.bnMode.onItemSelected = function( index )
   {
      TP.bnMode = self.bnModeIds[index];
      self.refresh();
   };
   this.bgAdvGroup.sizer.add( labelledRow( this.bgAdvGroup, "Working mode:", this.bnMode, T.bnMode ) );
   this.bgAdvGroup.sizer.add( makeCheck( this.bgAdvGroup, "bnAutoTarget",
      L( "Target background automatique (médiane de la preview)", "Automatic Target background (preview median)" ), T.bnAutoTarget ) );
   this.bgAdvGroup.sizer.add( makeNumeric( this.bgAdvGroup, "bnTarget", "Target background:", 0, 1, 7, T.bnTarget ) );

   // --- Advanced: SPCC --------------------------------------------------------
   this.spccGroup = makeGroup( "SpectrophotometricColorCalibration" );
   this.spccIconCombo = new ComboBox( this.spccGroup );
   this.spccIconCombo.toolTip = T.spccIcon;
   this.spccIconIds = [ "" ].concat( spccIcons() );
   this.spccIconCombo.addItem( L( "(réglages par défaut de SPCC)", "(SPCC default settings)" ) );
   for ( var k = 1; k < this.spccIconIds.length; ++k )
      this.spccIconCombo.addItem( this.spccIconIds[k] );
   this.spccIconCombo.onItemSelected = function( index ) { TP.spccIcon = self.spccIconIds[index]; };
   this.spccGroup.sizer.add( labelledRow( this.spccGroup, L( "Icône de process :", "Process icon:" ), this.spccIconCombo, T.spccIcon ) );

   // Filters and sensor, from the PixInsight filter database.
   var db = loadFilterDatabase();
   var noneItem = L( "(icône ou défaut)", "(icon or default)" );
   // Filters of the channel, plus the PAN (OSC / multiband) and untagged ones.
   function filterNames( channel )
   {
      var names = [];
      for ( var i = 0; i < db.filters.length; ++i )
      {
         var ch = db.filters[i].channel;
         if ( channel.length == 0 || ch == channel || ch == "PAN" || ch.length == 0 )
            names.push( db.filters[i].name );
      }
      return names;
   }
   function makeFilterCombo( key, names )
   {
      var cb = new ComboBox( self.spccGroup );
      cb.toolTip = T.spccFilters;
      cb.names = [ "" ].concat( names );
      cb.addItem( noneItem );
      for ( var i = 0; i < names.length; ++i )
         cb.addItem( names[i] );
      cb.onItemSelected = function( index ) { TP[key] = cb.names[index]; };
      return cb;
   }
   // Channel-tagged lists first; if the database carries no channel tags, all filters.
   var rNames = filterNames( "R" ), gNames = filterNames( "G" ), bNames = filterNames( "B" );
   if ( rNames.length == 0 || gNames.length == 0 || bNames.length == 0 )
      rNames = gNames = bNames = filterNames( "" );
   var qeNames = [];
   for ( var q = 0; q < db.qe.length; ++q )
      qeNames.push( db.qe[q].name );
   this.spccFilterR = makeFilterCombo( "spccFilterR", rNames );
   this.spccFilterG = makeFilterCombo( "spccFilterG", gNames );
   this.spccFilterB = makeFilterCombo( "spccFilterB", bNames );
   this.spccQE = makeFilterCombo( "spccQE", qeNames );
   var lNames = filterNames( "L" );
   this.spfcFilterL = makeFilterCombo( "spfcFilterL", lNames );
   this.spfcFilterL.toolTip = T.spfcFilterL;
   this.spccGroup.sizer.add( labelledRow( this.spccGroup, "Red filter:", this.spccFilterR, T.spccFilters ) );
   this.spccGroup.sizer.add( labelledRow( this.spccGroup, "Green filter:", this.spccFilterG, T.spccFilters ) );
   this.spccGroup.sizer.add( labelledRow( this.spccGroup, "Blue filter:", this.spccFilterB, T.spccFilters ) );
   this.spccGroup.sizer.add( labelledRow( this.spccGroup, L( "Filtre L (flux) :", "L filter (flux):" ), this.spfcFilterL, T.spfcFilterL ) );
   this.spccGroup.sizer.add( labelledRow( this.spccGroup, "QE curve:", this.spccQE, T.spccFilters ) );
   this.spccDbLabel = new Label( this.spccGroup );
   this.spccDbLabel.wordWrapping = true;
   this.spccDbLabel.text = db.path.length > 0
      ? format( L( "Base de filtres : %s (%d filtres, %d courbes QE)", "Filter database: %s (%d filters, %d QE curves)" ),
                db.path, db.filters.length, db.qe.length )
      : L( "Base de filtres introuvable (filters.xspd) : filtres et capteur de l'icône ou par défaut.",
           "Filter database not found (filters.xspd): filters and sensor from the icon or defaults." );
   this.spccGroup.sizer.add( this.spccDbLabel );
   this.spccGroup.sizer.add( makeCheck( this.spccGroup, "spccNeutralize", "Background neutralization", T.spccNeutralize ) );
   this.spccGroup.sizer.add( makeCheck( this.spccGroup, "spccUseROI",
      L( "Region of interest = preview de fond", "Region of interest = background preview" ), T.spccUseROI ) );
   this.spccGroup.sizer.add( makeCheck( this.spccGroup, "spccGraphs", "Generate graphs", T.spccGraphs ) );

   // --- Advanced: BlurXTerminator ---------------------------------------------
   this.bxtGroup = makeGroup( "BlurXTerminator" );
   this.bxtGroup.sizer.add( makeNumeric( this.bxtGroup, "bxtSharpenStars", "Sharpen Stars:", 0, 0.70, 2 ) );
   this.bxtGroup.sizer.add( makeNumeric( this.bxtGroup, "bxtAdjustStarHalos", "Adjust Star Halos:", -0.50, 0.50, 2 ) );
   this.bxtGroup.sizer.add( makeCheck( this.bxtGroup, "bxtAutoPSF", "Automatic PSF" ) );
   this.bxtGroup.sizer.add( makeNumeric( this.bxtGroup, "bxtPSFDiameter", "PSF Diameter:", 0, 8, 2, T.bxtPSFDiameter ) );
   this.bxtGroup.sizer.add( makeNumeric( this.bxtGroup, "bxtSharpenNonstellar", "Sharpen Nonstellar:", 0, 1, 2 ) );

   // --- Advanced: StarXTerminator ---------------------------------------------
   this.sxtGroup = makeGroup( "StarXTerminator" );
   this.sxtGroup.sizer.add( makeCheck( this.sxtGroup, "sxtUnscreen", "Unscreen Stars", T.sxtUnscreen ) );

   // --- Advanced: NoiseXTerminator --------------------------------------------
   this.nxtGroup = makeGroup( "NoiseXTerminator" );
   this.nxtGroup.sizer.add( makeCheck( this.nxtGroup, "nxtColorSep", "Intensity/color separation" ) );
   this.nxtGroup.sizer.add( makeCheck( this.nxtGroup, "nxtFreqSep", "Frequency separation" ) );
   this.nxtGroup.sizer.add( makeNumeric( this.nxtGroup, "nxtDenoise", "Denoise:", 0, 1, 2 ) );
   this.nxtGroup.sizer.add( makeNumeric( this.nxtGroup, "nxtDenoiseIntensity", "Denoise intensity:", 0, 1, 2 ) );
   this.nxtGroup.sizer.add( makeNumeric( this.nxtGroup, "nxtDenoiseColor", "Denoise color:", 0, 1, 2 ) );
   this.nxtGroup.sizer.add( makeNumeric( this.nxtGroup, "nxtDenoiseHF", "Denoise HF:", 0, 1, 2 ) );
   this.nxtGroup.sizer.add( makeNumeric( this.nxtGroup, "nxtDenoiseLF", "Denoise LF:", 0, 1, 2 ) );
   this.nxtGroup.sizer.add( makeNumeric( this.nxtGroup, "nxtDenoiseIntensityHF", "Denoise HF intensity:", 0, 1, 2 ) );
   this.nxtGroup.sizer.add( makeNumeric( this.nxtGroup, "nxtDenoiseIntensityLF", "Denoise LF intensity:", 0, 1, 2 ) );
   this.nxtGroup.sizer.add( makeNumeric( this.nxtGroup, "nxtDenoiseColorHF", "Denoise HF color:", 0, 1, 2 ) );
   this.nxtGroup.sizer.add( makeNumeric( this.nxtGroup, "nxtDenoiseColorLF", "Denoise LF color:", 0, 1, 2 ) );
   this.nxtGroup.sizer.add( makeNumeric( this.nxtGroup, "nxtFrequencyScale", "Frequency scale:", 1, 10, 1, T.nxtFrequencyScale ) );
   this.nxtGroup.sizer.add( makeNumeric( this.nxtGroup, "nxtDetail", "Detail:", 0, 1, 2 ) );
   this.nxtIterations = new SpinBox( this.nxtGroup );
   this.nxtIterations.minValue = 1;
   this.nxtIterations.maxValue = 5;
   this.nxtIterations.onValueUpdated = function( v ) { TP.nxtIterations = v; };
   this.nxtGroup.sizer.add( labelledRow( this.nxtGroup, "Iterations:", this.nxtIterations ) );

   // --- Advanced: Auto STF ----------------------------------------------------
   this.stfGroup = makeGroup( "Auto STF" );
   this.stfGroup.sizer.add( makeNumeric( this.stfGroup, "stfShadowsClipping", "Shadows clipping:", -10, 0, 2, T.stfShadowsClipping ) );
   this.stfGroup.sizer.add( makeNumeric( this.stfGroup, "stfTargetBackground", "Target background:", 0, 1, 2, T.stfTargetBackground ) );

   // --- Language --------------------------------------------------------------
   this.langLabel = new Label( this );
   this.langLabel.text = "Langue / Language :";
   this.langLabel.textAlignment = TextAlignment.Right | TextAlignment.VertCenter;
   this.langLabel.toolTip = T.lang;
   this.langCombo = new ComboBox( this );
   this.langCombo.addItem( "English" );
   this.langCombo.addItem( "Français" );
   this.langCombo.currentItem = LANG == "fr" ? 1 : 0;
   this.langCombo.toolTip = T.lang;
   this.langCombo.onItemSelected = function( idx )
   {
      var nl = idx == 1 ? "fr" : "en";
      if ( nl == LANG )
         return;
      LANG = nl;
      saveLanguage( nl );
      self.relaunch = true;
      self.ok();
   };
   var langRow = new HorizontalSizer;
   langRow.spacing = 4;
   langRow.addStretch();
   langRow.add( this.langLabel );
   langRow.add( this.langCombo );

   // --- Buttons ---------------------------------------------------------------
   this.newInstanceButton = new ToolButton( this );
   this.newInstanceButton.icon = this.scaledResource( ":/process-interface/new-instance.png" );
   this.newInstanceButton.setScaledFixedSize( 20, 20 );
   this.newInstanceButton.toolTip = T.newInstance;
   this.newInstanceButton.onMousePress = function()
   {
      this.hasFocus = true;
      saveParameters();
      this.pushed = false;
      this.dialog.newInstance();
   };

   this.resetButton = new ToolButton( this );
   this.resetButton.icon = this.scaledResource( ":/process-interface/reset.png" );
   this.resetButton.setScaledFixedSize( 20, 20 );
   this.resetButton.toolTip = T.reset;
   this.resetButton.onClick = function()
   {
      resetTP( true );
      self.updateControls();
   };

   this.runButton = new PushButton( this );
   this.runButton.text = L( "Exécuter", "Run" );
   this.runButton.icon = this.scaledResource( ":/icons/ok.png" );
   this.runButton.toolTip = T.run;
   this.runButton.onClick = function()
   {
      try
      {
         validate( TP );
      }
      catch ( e )
      {
         errorBox( bbErrText( e ) );
         return;
      }
      saveSettings();
      self.runRequested = true;
      self.ok();
   };

   this.closeButton = new PushButton( this );
   this.closeButton.text = L( "Fermer", "Close" );
   this.closeButton.icon = this.scaledResource( ":/icons/cancel.png" );
   this.closeButton.onClick = function()
   {
      saveSettings();
      self.cancel();
   };

   var bRow = new HorizontalSizer;
   bRow.spacing = 6;
   bRow.add( this.newInstanceButton );
   bRow.add( this.resetButton );
   bRow.addStretch();
   bRow.add( this.runButton );
   bRow.add( this.closeButton );

   var vs = this.content.sizer;
   vs.add( this.imagesGroup );
   vs.add( this.pipeGroup );
   vs.add( this.bgGroup );
   vs.add( this.solveGroup );
   vs.add( this.mgcGroup );
   vs.add( this.bgAdvGroup );
   vs.add( this.spccGroup );
   vs.add( this.bxtGroup );
   vs.add( this.sxtGroup );
   vs.add( this.nxtGroup );
   vs.add( this.stfGroup );
   vs.addStretch();

   this.sizer = new VerticalSizer;
   this.sizer.margin = 8;
   this.sizer.spacing = 8;
   this.sizer.add( this.helpLabel );
   this.sizer.add( this.scrollBox, 100 );
   this.sizer.add( langRow );
   this.sizer.add( bRow );
   this.userResizable = true;

   this.updateControls();
   this.updateMasterInfo();
}

// Star width and drizzle scale of the selected images, shown under the image list.
updateMasterInfo()
{
   var lines = [], small = false;
   var channels = CHANNELS.concat( [ L_CHANNEL ] );
   for ( var i = 0; i < channels.length; ++i )
   {
      var c = channels[i], view = findView( TP[c.idKey] );
      if ( view == null )
         continue;
      if ( this.masterInfo[view.id] === undefined )
         this.masterInfo[view.id] = { width: measureStarWidth( view ), drizzle: isDrizzle2x( view ) };
      var info = this.masterInfo[view.id];
      if ( !info.drizzle && info.width > 0 && info.width < SMALL_STARS )
         small = true;
      lines.push( c.key + ( info.width > 0 ? format( L( " : étoiles %.1f px", ": stars %.1f px" ), info.width ) : "" ) +
                  ( info.drizzle ? " (drizzle 2x)" : "" ) );
   }
   this.masterLabel.text = "<p>" + lines.join( " &nbsp; " ) + ( small ?
      L( "<br><b>Petites étoiles : un master drizzle 2x donne un retrait plus propre.</b>",
         "<br><b>Small stars: a drizzle 2x master gives a cleaner star removal.</b>" ) : "" ) + "</p>";
   this.masterLabel.visible = lines.length > 0;
   this.checks.drizzleReduce.enabled = reductionNeeded( { drizzleReduce: true, rId: TP.rId, gId: TP.gId, bId: TP.bId, lId: TP.lId } );
   this.layoutScroll();
}

// Resize the scroll viewport to its contents, so the vertical scroll bar
// follows the groups currently shown.
layoutScroll()
{
   var c = this.content;
   c.setMinSize( 1, 1 );
   c.adjustToContents();
   this.contentMinWidth = c.width;
   var h = c.height;
   c.setMinSize( c.width, h );
   var bw = c.width + this.logicalPixelsToPhysical( 24 );
   if ( this.scrollBox.minWidth < bw )
      this.scrollBox.setMinWidth( bw );
   this.updateScrollRange();
}

// Vertical scroll range from the overflow of the content over the viewport;
// the content is stretched to the viewport width so the groups fill it.
updateScrollRange()
{
   if ( !this.content || !this.scrollBox )
      return;
   var vp = this.scrollBox.viewport;
   var c = this.content;
   var w = Math.max( this.contentMinWidth || c.width, vp.width );
   if ( c.width != w )
      c.resize( w, c.height );
   var max = Math.max( 0, c.height - vp.height );
   this.scrollBox.setVerticalScrollRange( 0, max );
   this.scrollBox.pageHeight = vp.height;
   this.scrollBox.lineHeight = this.logicalPixelsToPhysical( 24 );
   var pos = Math.min( this.scrollBox.verticalScrollPosition, max );
   this.scrollBox.verticalScrollPosition = pos;
   c.move( 0, -pos );
}

// Push the settings into the controls.
updateControls()
{
   for ( var k in this.numerics )
      this.numerics[k].setValue( TP[k] );
   for ( var k in this.checks )
      this.checks[k].checked = TP[k];
   this.outStarless.text = TP.outStarless;
   this.outStars.text = TP.outStars;
   this.outStarlessL.text = TP.outStarlessL;
   this.bgName.text = TP.bgName;
   this.bgAuto.checked = TP.bgSource != "preview";
   this.bgFromPreview.checked = TP.bgSource == "preview";
   var gi = MGC_SCALES.indexOf( Math.round( TP.mgcScale ) );
   if ( gi < 0 )
   {
      gi = MGC_SCALES.indexOf( DEFAULTS.mgcScale );
      TP.mgcScale = DEFAULTS.mgcScale;
   }
   this.mgcScale.currentItem = gi;
   var mi = this.bnModeIds.indexOf( TP.bnMode );
   if ( mi < 0 )
   {
      mi = 0;
      TP.bnMode = "TargetBackground";
   }
   this.bnMode.currentItem = mi;
   var si = this.spccIconIds.indexOf( TP.spccIcon );
   if ( si < 0 )
   {
      si = 0;
      TP.spccIcon = "";
   }
   this.spccIconCombo.currentItem = si;
   var combos = [ [ this.spccFilterR, "spccFilterR" ], [ this.spccFilterG, "spccFilterG" ],
                  [ this.spccFilterB, "spccFilterB" ], [ this.spccQE, "spccQE" ],
                  [ this.spfcFilterL, "spfcFilterL" ] ];
   for ( var c = 0; c < combos.length; ++c )
   {
      var idx = combos[c][0].names.indexOf( TP[combos[c][1]] );
      if ( idx < 0 )
      {
         idx = 0;
         TP[combos[c][1]] = "";
      }
      combos[c][0].currentItem = idx;
   }
   this.nxtIterations.value = Math.round( TP.nxtIterations );
   this.refresh();
}

// Enable and show the controls according to the settings.
refresh()
{
   var n = this.numerics;
   var adv = TP.advanced;

   this.bgGroup.enabled = TP.bgEnabled;
   this.bgPreviewList.enabled = TP.bgSource == "preview";

   this.mgcGroup.visible = adv;
   this.bgAdvGroup.visible = adv;
   this.solveGroup.visible = adv;
   this.spccGroup.visible = adv;
   this.bxtGroup.visible = adv;
   this.sxtGroup.visible = adv;
   this.nxtGroup.visible = adv;
   this.stfGroup.visible = adv;

   var useL = TP.lId.length > 0;
   var useMGC = TP.mgcEnabled || ( useL && TP.mgcLEnabled );
   this.mgcGroup.enabled = useMGC;
   n.mgcEdgeAggressiveness.enabled = TP.mgcEdgeCorrection;
   this.bgAdvGroup.enabled = TP.bgEnabled;
   n.bgSize.enabled = TP.bgSource != "preview";
   n.bgMargin.enabled = TP.bgSource != "preview";
   n.bgWeight.enabled = TP.bgSource != "preview";
   n.bgCount.enabled = TP.bgSource != "preview";
   this.checks.bgCheckSize.enabled = TP.bgSource != "preview";
   this.checks.bgFromL.enabled = TP.bgEnabled && useL && TP.bgSource != "preview";
   n.bnSigmas.enabled = TP.bnAutoHigh;
   n.bnHigh.enabled = !TP.bnAutoHigh;
   this.checks.bnAutoTarget.enabled = TP.bnMode == "TargetBackground";
   n.bnTarget.enabled = TP.bnMode == "TargetBackground" && !TP.bnAutoTarget;
   this.solveGroup.enabled = TP.solveEnabled;
   this.spccGroup.enabled = TP.spccEnabled || useMGC;  // SPFC uses the same filters and sensor
   this.checks.spccUseROI.enabled = TP.spccNeutralize && TP.bgEnabled;
   this.bxtGroup.enabled = TP.bxtEnabled || ( useL && TP.bxtLEnabled );
   this.checks.gradSecondPass.enabled = TP.mgcEnabled || ( useL && TP.mgcLEnabled );
   this.sxtGroup.enabled = TP.sxtEnabled || ( useL && TP.sxtLEnabled );
   this.nxtGroup.enabled = TP.nxtEnabled || ( useL && TP.nxtLEnabled );
   this.checks.mgcLEnabled.enabled = useL;
   this.spfcFilterL.enabled = useL && TP.mgcLEnabled;
   this.checks.bxtLEnabled.enabled = useL;
   this.checks.sxtLEnabled.enabled = useL;
   this.checks.nxtLEnabled.enabled = useL;
   this.outStarlessL.enabled = useL;
   this.stfGroup.enabled = TP.autoSTF;

   // BlurXTerminator: Automatic PSF disables PSF Diameter.
   n.bxtPSFDiameter.enabled = !TP.bxtAutoPSF;

   // NoiseXTerminator: show only the settings used by the selected separation mode.
   var cs = TP.nxtColorSep, fs = TP.nxtFreqSep;
   n.nxtDenoise.visible            = !cs && !fs;
   n.nxtDenoiseIntensity.visible   =  cs && !fs;
   n.nxtDenoiseColor.visible       =  cs && !fs;
   n.nxtDenoiseHF.visible          = !cs &&  fs;
   n.nxtDenoiseLF.visible          = !cs &&  fs;
   n.nxtDenoiseIntensityHF.visible =  cs &&  fs;
   n.nxtDenoiseIntensityLF.visible =  cs &&  fs;
   n.nxtDenoiseColorHF.visible     =  cs &&  fs;
   n.nxtDenoiseColorLF.visible     =  cs &&  fs;
   n.nxtFrequencyScale.visible     =  fs;

   this.layoutScroll();
   this.adjustToContents();
}
};

// ============================================================================
// Entry point
// ============================================================================

function main()
{
   LANG = detectLanguage();
   resetTP( false );
   if ( Parameters.isGlobalTarget || Parameters.isViewTarget )
      loadParameters();
   else
      loadSettings();

   for ( ;; )
   {
      var dialog = new BBDialog;
      dialog.execute();
      if ( dialog.relaunch )
         continue;
      if ( dialog.runRequested )
         try
         {
            runPipeline( TP );
         }
         catch ( e )
         {
            console.criticalln( SCRIPT_TITLE + " : " + bbErrText( e ) );
            console.flush();
         }
      break;
   }
}

main();
