// Messaggi brevi non bloccanti (toast): conferme e informazioni che non richiedono una decisione.
// Gli errori che richiedono attenzione restano con alert o messaggi nella pagina.
let contenitore = null;
let timer = null;

export function mostraToast(testo){
  if(!contenitore){
    contenitore = document.createElement("div");
    contenitore.className = "toast";
    contenitore.setAttribute("role", "status");
    contenitore.setAttribute("aria-live", "polite");
    document.body.appendChild(contenitore);
  }
  contenitore.textContent = testo;
  contenitore.classList.add("visibile");
  clearTimeout(timer);
  timer = setTimeout(()=>contenitore.classList.remove("visibile"), 3600);
}
window.mostraToast = mostraToast;
