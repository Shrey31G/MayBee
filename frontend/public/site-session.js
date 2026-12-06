// The static pages (/, /how-it-works, /ledger, /faq) are plain files: they can't
// read the httpOnly session cookie, so they ask the server whether someone is
// signed in. If so, every link marked data-signed-in changes:
//   data-signed-in="hide"                   the link (or its list item) is hidden
//   data-signed-in="/markets|Go to markets" the link goes there, with that label
// Signed out, or if the request fails, the page stays as it is.
(async () => {
  let signedIn = false;
  try {
    const res = await fetch("/api/session", { cache: "no-store", credentials: "same-origin" });
    if (res.ok) signedIn = (await res.json()).signedIn === true;
  } catch {
    return;
  }
  if (!signedIn) return;

  for (const el of document.querySelectorAll("[data-signed-in]")) {
    const rule = el.getAttribute("data-signed-in");
    if (rule === "hide") {
      (el.closest("li") ?? el).hidden = true;
      continue;
    }
    const [href, label] = rule.split("|");
    el.setAttribute("href", href);
    // keep any icon inside the link (the arrow); replace only its words
    const words = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
    if (words) words.textContent = label;
    else el.prepend(label);
  }
})();
