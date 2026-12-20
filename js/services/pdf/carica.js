// Caricamento pigro di jsPDF: la libreria (circa 400 KB) serve solo quando si genera un PDF,
// quindi non blocca piu' l'avvio dell'app. La prima generazione la scarica (o la prende dalla
// cache del service worker), le successive riusano la stessa copia gia' caricata.
let promessa = null;

export function assicuraJsPDF(){
  if(window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf);
  if(!promessa){
    promessa = new Promise((ok, ko)=>{
      const s = document.createElement("script");
      s.src = "./js/vendor/jspdf.umd.min.js";
      s.onload = ()=>window.jspdf && window.jspdf.jsPDF ? ok(window.jspdf) : ko(new Error("jsPDF non disponibile"));
      s.onerror = ()=>{ promessa = null; ko(new Error("Impossibile caricare la libreria PDF")); };
      document.head.appendChild(s);
    });
  }
  return promessa;
}
