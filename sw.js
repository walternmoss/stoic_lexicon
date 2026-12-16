/* Service Worker for walternmoss/stoic_lexicon */
const CACHE_NAME = "stoic_lexicon-cache";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./assets/css/lexicon.css",
  "./assets/js/lexicon.js",
  "./assets/icons/icon.svg",
  "./assets/icons/apple-touch-icon.png",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./data/lexicon_data.json"
];

const AUDIO_ASSETS = [
  "./audio/hegemonikon.mp3",
  "./audio/prohairesis.mp3",
  "./audio/ta-eph-hemin.mp3",
  "./audio/chresis-ton-phantasion.mp3",
  "./audio/phantasia.mp3",
  "./audio/synkatathesis.mp3",
  "./audio/katalepsis.mp3",
  "./audio/epoche.mp3",
  "./audio/hypolepsis.mp3",
  "./audio/prolepseis.mp3",
  "./audio/prosoche.mp3",
  "./audio/dogma.mp3",
  "./audio/horme.mp3",
  "./audio/propatheia.mp3",
  "./audio/pathos.mp3",
  "./audio/apatheia.mp3",
  "./audio/eupatheia.mp3",
  "./audio/episteme.mp3",
  "./audio/doxa.mp3",
  "./audio/dianoia.mp3",
  "./audio/nous.mp3",
  "./audio/orexis.mp3",
  "./audio/ekklisis.mp3",
  "./audio/logos.mp3",
  "./audio/physis.mp3",
  "./audio/pneuma.mp3",
  "./audio/tonos.mp3",
  "./audio/heimarmene.mp3",
  "./audio/syneimarmena.mp3",
  "./audio/sympatheia.mp3",
  "./audio/kosmos.mp3",
  "./audio/theos.mp3",
  "./audio/pronoia.mp3",
  "./audio/holos.mp3",
  "./audio/atonia.mp3",
  "./audio/hexis.mp3",
  "./audio/psyche.mp3",
  "./audio/soma.mp3",
  "./audio/hyle.mp3",
  "./audio/ekpyrosis.mp3",
  "./audio/ho-nomos-ho-koinos.mp3",
  "./audio/lekton.mp3",
  "./audio/axioma.mp3",
  "./audio/eudaimonia.mp3",
  "./audio/arete.mp3",
  "./audio/kalon.mp3",
  "./audio/adiaphora.mp3",
  "./audio/proegmena.mp3",
  "./audio/apoproegmena.mp3",
  "./audio/kathekon.mp3",
  "./audio/katorthoma.mp3",
  "./audio/oikeiosis.mp3",
  "./audio/virtutis-materia.mp3",
  "./audio/telos.mp3",
  "./audio/autarkeia.mp3",
  "./audio/kakia.mp3",
  "./audio/phronesis.mp3",
  "./audio/dikaiosyne.mp3",
  "./audio/andreia.mp3",
  "./audio/sophrosyne.mp3",
  "./audio/axia.mp3",
  "./audio/nosema.mp3",
  "./audio/phobos.mp3",
  "./audio/epithymia.mp3",
  "./audio/lype.mp3",
  "./audio/hedone.mp3",
  "./audio/chara.mp3",
  "./audio/eulabeia.mp3",
  "./audio/boulesis.mp3",
  "./audio/eunoia.mp3",
  "./audio/ethos.mp3",
  "./audio/sophos.mp3",
  "./audio/polis.mp3",
  "./audio/anthropos.mp3",
  "./audio/askesis.mp3",
  "./audio/hupexairesis.mp3",
  "./audio/procheiron.mp3",
  "./audio/praemeditatio-malorum.mp3",
  "./audio/memento-mori.mp3",
  "./audio/amor-fati.mp3",
  "./audio/techne-biou.mp3",
  "./audio/prokopton.mp3",
  "./audio/melete.mp3",
  "./audio/hypomnemata.mp3",
  "./audio/anechou-kai-apechou.mp3",
  "./audio/homologoumenos-te-physei-zen.mp3",
  "./audio/to-eis-heauton-anachorein.mp3"
];

function isFreshFirstRequest(urlStr) {
  return urlStr.endsWith("/data/lexicon_data.json") ||
    urlStr.endsWith("/index.html") ||
    urlStr.endsWith("/");
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(CORE_ASSETS);
      await Promise.allSettled(
        AUDIO_ASSETS.map((url) =>
          fetch(url).then((resp) => {
            if (resp && resp.ok) return cache.put(url, resp);
            return null;
          })
        )
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (isFreshFirstRequest(url.pathname)) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const networkFetch = fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});