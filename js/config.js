// Where online clubs are kept. Leave both empty to run without a server.
// The key is Supabase's publishable key. It is meant for browsers and opens nothing by itself:
// server/schema.sql lets it call a few functions, and each of those asks for a club's own key.
export const SERVER = {
  url: 'https://zyjlgjeziwtnzyepekji.supabase.co',
  key: 'sb_publishable_dcTR3DlwuEDvztkpOxw8DQ_yM1xV2nh',
};
