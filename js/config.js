/* Public configuration. Fill these in after supabase/schema.sql is applied
   and `wdyh` is added to the Supabase exposed schemas.
   The anon key is meant to be public. Never put the service-role key,
   a Facebook Page token, or any other secret in this file. */
window.WDYH_CONFIG = {
  SUPABASE_URL: "https://oiousqgzqcjanikglkxl.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_IJHa5taHcttV2DSZq45fWQ_bVbRDbA2",
  /* Boolean true shows Log in with Facebook (Supabase Auth). Leave false until Meta is ready. */
  FACEBOOK_LOGIN_ENABLED: false
};
