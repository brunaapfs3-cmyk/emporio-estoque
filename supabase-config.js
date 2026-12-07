// Configuração pública do Supabase para o Empório Bikes e Motos.
// A chave publishable pode ser usada no navegador; nunca coloque service_role aqui.
(() => {
  const SUPABASE_URL = 'https://ryfkrigdktvjmanhibim.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_1xtlEOOrJ-EUt991EGA00g_A4FsgkLO';
  if (!window.supabase?.createClient) {
    console.error('Biblioteca do Supabase não foi carregada.');
    return;
  }
  window.supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY
  );
})();
