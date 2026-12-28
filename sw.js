/* ============================================================
   SCARLETT — service worker (Web Push préparé + repli hors-ligne)
   ------------------------------------------------------------
   HONNÊTE : ce fichier seul ne peut recevoir AUCUNE notification.
   Un push Web n'arrive que si un serveur d'envoi (clés VAPID)
   envoie un message à l'abonnement de l'appareil. Tant que ce
   serveur n'existe pas, aucun SOS ne peut alerter app fermée
   sur iPhone / navigateur. La veille réelle app fermée existe
   dans l'app Android SCARLETT (service natif), pas ici.

   Rôle aujourd'hui :
   - permettre l'abonnement push le jour où la clé VAPID publique
     sera configurée dans index.html (VAPID_CLE_PUBLIQUE) ;
   - afficher la notification quand un push arrivera ;
   - repli hors-ligne minimal pour la page, sans bloquer les
     mises à jour (réseau d'abord pour les navigations).
   ============================================================ */
"use strict";

var CACHE = "scarlett-v1";
var RESSOURCES = ["./", "./index.html"];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.addAll(RESSOURCES); })
      .catch(function () { /* repli seulement : ne pas bloquer l'installation */ })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (noms) {
      return Promise.all(noms.map(function (nom) {
        return nom === CACHE ? null : caches.delete(nom);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

/* Réseau d'abord pour les navigations : les mises à jour de la page
   arrivent toujours ; le cache ne sert que hors-ligne. */
self.addEventListener("fetch", function (event) {
  var requete = event.request;
  if (requete.method !== "GET" || requete.mode !== "navigate") return;
  event.respondWith(
    fetch(requete).then(function (reponse) {
      if (!reponse.ok) return reponse;
      var copie = reponse.clone();
      caches.open(CACHE).then(function (cache) {
        cache.put("./index.html", copie);
      }).catch(function () {});
      return reponse;
    }).catch(function () {
      return caches.match("./index.html").then(function (enCache) {
        return enCache || caches.match("./");
      });
    })
  );
});

/* Push entrant (uniquement quand le serveur d'envoi VAPID existera).
   Charge utile attendue : JSON {title, body, url, tag} ou texte brut. */
self.addEventListener("push", function (event) {
  var donnees = {};
  if (event.data) {
    try { donnees = event.data.json(); }
    catch (e) {
      try { donnees = { body: event.data.text() }; } catch (e2) { donnees = {}; }
    }
  }
  var titre = donnees.title || "SCARLETT";
  var options = {
    body: donnees.body || "",
    tag: donnees.tag || "scarlett-sos",
    renotify: true,
    requireInteraction: true,
    vibrate: [300, 120, 300, 120, 500],
    data: { url: donnees.url || "./" }
  };
  /* Actions seulement si le navigateur les supporte (pas sur iOS). */
  if (self.Notification && "actions" in Notification.prototype) {
    options.actions = [
      { action: "ouvrir", title: "Ouvrir SCARLETT" },
      { action: "911", title: "Appeler le 911" }
    ];
  }
  event.waitUntil(self.registration.showNotification(titre, options));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var url = (event.notification.data && event.notification.data.url) || "./";
  if (event.action === "911") {
    /* tel: depuis un service worker n'est pas garanti partout :
       essayer, sinon ouvrir l'app (bouton 911 visible en permanence). */
    event.waitUntil(
      self.clients.openWindow("tel:911").catch(function () {
        return ouvrirOuFocaliser(url);
      })
    );
    return;
  }
  event.waitUntil(ouvrirOuFocaliser(url));
});

function ouvrirOuFocaliser(url) {
  var cible = new URL(url, self.registration.scope).href;
  return self.clients.matchAll({ type: "window", includeUncontrolled: true })
    .then(function (fenetres) {
      for (var i = 0; i < fenetres.length; i++) {
        var f = fenetres[i];
        if (f.url.indexOf(self.registration.scope) === 0 && "focus" in f) {
          if ("navigate" in f && f.url !== cible) {
            return f.navigate(cible).then(function (nf) { return (nf || f).focus(); })
              .catch(function () { return f.focus(); });
          }
          return f.focus();
        }
      }
      return self.clients.openWindow(cible);
    });
}
