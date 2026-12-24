// Polymath Slides: the order the file format demands. PowerPoint offers to
// "repair" a file whose children are in the wrong order, so anything the app adds
// is placed with these lists.

const FILLS = ['a:noFill', 'a:solidFill', 'a:gradFill', 'a:blipFill', 'a:pattFill', 'a:grpFill'];
const EFFECTS = ['a:effectLst', 'a:effectDag'];

export const ORDER = {
  shapeProperties: ['a:xfrm', 'a:custGeom', 'a:prstGeom', ...FILLS, 'a:ln', ...EFFECTS, 'a:scene3d', 'a:sp3d', 'a:extLst'],
  groupProperties: ['a:xfrm', ...FILLS, ...EFFECTS, 'a:scene3d', 'a:extLst'],
  line: [...FILLS, 'a:prstDash', 'a:custDash', 'a:round', 'a:bevel', 'a:miter', 'a:headEnd', 'a:tailEnd', 'a:extLst'],
  effects: ['a:blur', 'a:fillOverlay', 'a:glow', 'a:innerShdw', 'a:outerShdw', 'a:prstShdw', 'a:reflection', 'a:softEdge'],
  body: ['a:prstTxWarp', 'a:noAutofit', 'a:normAutofit', 'a:spAutoFit', 'a:scene3d', 'a:sp3d', 'a:flatTx', 'a:extLst'],
  paragraph: ['a:lnSpc', 'a:spcBef', 'a:spcAft', 'a:buClrTx', 'a:buClr', 'a:buSzTx', 'a:buSzPct', 'a:buSzPts', 'a:buFontTx', 'a:buFont', 'a:buNone', 'a:buAutoNum', 'a:buChar', 'a:buBlip', 'a:tabLst', 'a:defRPr', 'a:extLst'],
  run: ['a:ln', ...FILLS, ...EFFECTS, 'a:highlight', 'a:uLnTx', 'a:uLn', 'a:uFillTx', 'a:uFill', 'a:latin', 'a:ea', 'a:cs', 'a:sym', 'a:hlinkClick', 'a:hlinkMouseOver', 'a:rtl', 'a:extLst'],
  textBody: ['a:bodyPr', 'a:lstStyle', 'a:p'],
  listStyle: ['a:defPPr', 'a:lvl1pPr', 'a:lvl2pPr', 'a:lvl3pPr', 'a:lvl4pPr', 'a:lvl5pPr', 'a:lvl6pPr', 'a:lvl7pPr', 'a:lvl8pPr', 'a:lvl9pPr', 'a:extLst'],
  cell: ['a:lnL', 'a:lnR', 'a:lnT', 'a:lnB', 'a:lnTlToBr', 'a:lnBlToTr', 'a:cell3D', ...FILLS, 'a:headers', 'a:extLst'],
  tableProperties: [...FILLS, ...EFFECTS, 'a:tableStyle', 'a:tableStyleId', 'a:extLst'],
  slide: ['p:cSld', 'p:clrMapOvr', 'mc:AlternateContent', 'p:transition', 'p:timing', 'p:hf', 'p:extLst'],
  layout: ['p:cSld', 'p:clrMapOvr', 'mc:AlternateContent', 'p:transition', 'p:timing', 'p:hf', 'p:extLst'],
  master: ['p:cSld', 'p:clrMap', 'p:sldLayoutIdLst', 'mc:AlternateContent', 'p:transition', 'p:timing', 'p:hf', 'p:txStyles', 'p:extLst'],
  slideData: ['p:bg', 'p:spTree', 'p:custDataLst', 'p:controls', 'p:extLst'],
  applicationProperties: ['p:ph', 'a:audioCd', 'a:wavAudioFile', 'a:audioFile', 'a:videoFile', 'a:quickTimeFile', 'p:custDataLst', 'p:extLst'],
  nonVisual: ['a:hlinkClick', 'a:hlinkHover', 'a:extLst'],
  presentation: ['p:sldMasterIdLst', 'p:notesMasterIdLst', 'p:handoutMasterIdLst', 'p:sldIdLst', 'p:sldSz', 'p:notesSz', 'p:smartTags', 'p:embeddedFontLst', 'p:custShowLst', 'p:photoAlbum', 'p:custDataLst', 'p:kinsoku', 'p:defaultTextStyle', 'p:modifyVerifier', 'p:extLst'],
  blip: ['a:alphaBiLevel', 'a:alphaCeiling', 'a:alphaFloor', 'a:alphaInv', 'a:alphaMod', 'a:alphaModFix', 'a:alphaRepl', 'a:biLevel', 'a:blur', 'a:clrChange', 'a:clrRepl', 'a:duotone', 'a:fillOverlay', 'a:grayscl', 'a:hsl', 'a:lum', 'a:tint', 'a:extLst'],
  blipFill: ['a:blip', 'a:srcRect', 'a:tile', 'a:stretch'],
  shape: ['p:nvSpPr', 'p:spPr', 'p:style', 'p:txBody', 'p:extLst'],
};
export const FILL_GROUP = FILLS;
export const EFFECT_GROUP = EFFECTS;
export const AUTOFIT_GROUP = ['a:noAutofit', 'a:normAutofit', 'a:spAutoFit'];
export const BULLET_GROUP = ['a:buNone', 'a:buAutoNum', 'a:buChar', 'a:buBlip'];
