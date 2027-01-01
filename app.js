const config = window.READING_TRACKER_CONFIG;
const authView = document.querySelector("#auth-view");
const appView = document.querySelector("#app-view");
const authMessage = document.querySelector("#auth-message");
const signInForm = document.querySelector("#sign-in-form");
const emailCodeForm = document.querySelector("#email-code-form");
const emailCodeInput = document.querySelector("#email-code");
const entryMessage = document.querySelector("#entry-message");
const circleMessage = document.querySelector("#circle-message");
const circleDialog = document.querySelector("#circle-dialog");
const circleForm = document.querySelector("#circle-form");
const circleSelect = document.querySelector("#circle-select");
const activityList = document.querySelector("#activity-list");
const displayNameDialog = document.querySelector("#display-name-dialog");
const displayNameForm = document.querySelector("#display-name-form");
const displayNameMessage = document.querySelector("#display-name-message");
const formatLabels = { kindle: "Kindle", paper: "Paper", audiobook: "Audiobook" };

let supabase;
let currentUser;
let circles = [];
let activeCircleId;
let realtimeChannel;
let dialogMode = "create";
let initializedUserId;
let pendingEmail;
let deferredInstallPrompt;

const installButton = document.querySelector("#install-app");
const installHelpDialog = document.querySelector("#install-help-dialog");
const installHelpCopy = document.querySelector("#install-help-copy");

function isStandaloneApp() {
  return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
}

function isAppleMobileDevice() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./service-worker.js").catch((error) => {
      console.error("Could not register the service worker:", error);
    });
  }
}

window.addEventListener("load", registerServiceWorker);

if (isStandaloneApp()) {
  installButton.classList.add("hidden");
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = undefined;
  installButton.classList.add("hidden");
});

function showInstallHelp() {
  installHelpCopy.textContent = isAppleMobileDevice()
    ? "On iPhone, open this page in Safari, tap Share, then choose Add to Home Screen. iOS does not let websites open this system action directly. After adding it, launch Reading Circle from its Home Screen icon."
    : "Use your browser’s menu and choose Install app or Add to Home Screen. If your browser supports one-tap installation, use the Add to Home Screen button again when the install prompt is available.";
  installHelpDialog.showModal();
}

installButton.addEventListener("click", async () => {
  if (!deferredInstallPrompt) {
    showInstallHelp();
    return;
  }

  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = undefined;
});

document.querySelector("#close-install-help").addEventListener("click", () => installHelpDialog.close());
document.querySelector("#dismiss-install-help").addEventListener("click", () => installHelpDialog.close());

function showMessage(element, text, isError = false) {
  element.textContent = text;
  element.classList.toggle("error", isError);
}

function userLabel(user) {
  return user.user_metadata?.full_name?.trim() || user.email?.split("@")[0] || "Reader";
}

function setAuthenticated(isAuthenticated) {
  authView.classList.toggle("hidden", isAuthenticated);
  appView.classList.toggle("hidden", !isAuthenticated);
  document.querySelector("#sign-out").classList.toggle("hidden", !isAuthenticated);
}


function setDialogMode(mode) {
  dialogMode = mode;
  const creating = mode === "create";

  document.querySelector("#dialog-title").textContent =
    creating ? "Create a circle" : "Join a circle";

  document.querySelector("#create-fields").classList.toggle("hidden", !creating);
  document.querySelector("#join-fields").classList.toggle("hidden", creating);

  document.querySelector("#circle-name").required = creating;
  document.querySelector("#circle-name").disabled = !creating;

  document.querySelector("#invite-code").required = !creating;
  document.querySelector("#invite-code").disabled = creating;

  document.querySelector("#circle-submit").textContent =
    creating ? "Create circle" : "Join circle";

  document.querySelector("#switch-mode").textContent =
    creating ? "I have an invite code" : "Create a new circle";

  circleMessage.textContent = "";
}

async function loadCircles(preferredId) {
  const { data, error } = await supabase
    .from("group_members")
    .select("group_id, reading_groups(id, name, invite_code)")
    .eq("user_id", currentUser.id);
  if (error) throw error;

  circles = (data || []).map((row) => row.reading_groups).filter(Boolean);
  circleSelect.replaceChildren();
  for (const circle of circles) {
    const option = document.createElement("option");
    option.value = circle.id;
    option.textContent = circle.name;
    circleSelect.append(option);
  }

  if (!circles.length) {
    activeCircleId = null;
    document.querySelector("#empty-circles").classList.remove("hidden");
    document.querySelector("#circle-content").classList.add("hidden");
    if (!circleDialog.open) circleDialog.showModal();
    setDialogMode("create");
    return;
  }

  document.querySelector("#empty-circles").classList.add("hidden");
  document.querySelector("#circle-content").classList.remove("hidden");
  const selected = circles.find((circle) => circle.id === preferredId)
    || circles.find((circle) => circle.id === activeCircleId)
    || circles[0];
  activeCircleId = selected.id;
  circleSelect.value = selected.id;
  document.querySelector("#circle-heading").textContent = selected.name;
  await loadEntries();
  subscribeToEntries();
}

function renderEntry(entry) {
  const item = document.createElement("article");
  item.className = "activity-item";

  const avatar = document.createElement("span");
  avatar.className = "avatar";
  avatar.textContent = entry.reader_name.slice(0, 2);

  const copy = document.createElement("div");
  copy.className = "activity-copy";
  const title = document.createElement("p");
  title.className = "activity-title";
  title.textContent = entry.title;
  const meta = document.createElement("p");
  meta.className = "activity-meta";
  const date = new Date(entry.created_at);
  const progress = entry.format === "audiobook" && entry.chapter?.trim()
    ? ` · ${entry.chapter.trim()}`
    : "";
  meta.textContent = `${entry.reader_name} · ${formatLabels[entry.format]}${progress} · ${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
  copy.append(title, meta);

  const total = document.createElement("div");
  total.className = "activity-total";
  const amount = document.createElement("strong");
  amount.textContent = `${entry.pages} pages`;
  const time = document.createElement("span");
  time.textContent = `${entry.minutes} min`;
  total.append(amount, time);

  if (entry.user_id === currentUser.id) {
    const deleteButton = document.createElement("button");
    deleteButton.className = "delete-entry";
    deleteButton.type = "button";
    deleteButton.textContent = "Delete";
    deleteButton.setAttribute("aria-label", `Delete ${entry.title}`);
    deleteButton.addEventListener("click", async () => {
      if (!window.confirm(`Delete "${entry.title}"? This can't be undone.`)) return;

      deleteButton.disabled = true;
      showMessage(entryMessage, "Deleting your entry…");
      try {
        const { error } = await supabase
          .from("reading_entries")
          .delete()
          .eq("id", entry.id)
          .eq("user_id", currentUser.id);
        if (error) {
          showMessage(entryMessage, error.message, true);
          return;
        }

        await loadEntries();
        showMessage(entryMessage, "Reading entry deleted.");
      } catch (error) {
        showMessage(entryMessage, error.message, true);
      } finally {
        deleteButton.disabled = false;
      }
    });
    total.append(deleteButton);
  }

  item.append(avatar, copy, total);
  return item;
}

async function loadEntries() {
  if (!activeCircleId) return;
  const { data, error } = await supabase
    .from("reading_entries")
    .select("id, user_id, title, pages, minutes, format, chapter, reader_name, created_at")
    .eq("group_id", activeCircleId)
    .order("created_at", { ascending: false });
  if (error) throw error;

  const entries = data || [];
  activityList.replaceChildren(...entries.map(renderEntry));
  document.querySelector("#no-activity").classList.toggle("hidden", entries.length > 0);
  const pages = entries.reduce((sum, entry) => sum + entry.pages, 0);
  const minutes = entries.reduce((sum, entry) => sum + entry.minutes, 0);
  document.querySelector("#total-pages").textContent = pages.toLocaleString();
  const totalTime = document.querySelector("#total-time");
  totalTime.replaceChildren(document.createTextNode(minutes.toLocaleString()));
  const unit = document.createElement("small");
  unit.textContent = " min";
  totalTime.append(unit);

  const latest = entries[0];
  document.querySelector("#latest-book").textContent = latest?.title || "Your next read is waiting";
  document.querySelector("#latest-reader").textContent = latest
    ? `Last logged by ${latest.reader_name}`
    : "Log a session to get started";
}

function subscribeToEntries() {
  if (realtimeChannel) supabase.removeChannel(realtimeChannel);
  realtimeChannel = supabase
    .channel(`reading-entries-${activeCircleId}`)
    .on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "reading_entries",
      filter: `group_id=eq.${activeCircleId}`
    }, () => {
      loadEntries().catch((error) => showMessage(entryMessage, error.message, true));
    })
    .subscribe();
}

async function initializeApp(user) {
  if (initializedUserId === user.id) return;
  initializedUserId = user.id;
  currentUser = user;
  setAuthenticated(true);
  try {
    await loadCircles();
  } catch (error) {
    initializedUserId = undefined;
    showMessage(entryMessage, error.message, true);
  }
}

signInForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = new FormData(signInForm).get("email").trim();
  showMessage(authMessage, "Sending your sign-in email…");
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: "https://dorieyc.github.io/reading-tracker/",
      shouldCreateUser: true
    }
  });
  if (error) {
    showMessage(authMessage, error.message, true);
    return;
  }

  pendingEmail = email;
  signInForm.classList.add("hidden");
  emailCodeForm.classList.remove("hidden");
  emailCodeInput.focus();
  showMessage(authMessage, "Check your email for a sign-in code, then enter it here.");
});

emailCodeForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!pendingEmail) return;

  const verifyButton = emailCodeForm.querySelector('button[type="submit"]');
  verifyButton.disabled = true;
  showMessage(authMessage, "Verifying your code…");
  const { data, error } = await supabase.auth.verifyOtp({
    email: pendingEmail,
    token: emailCodeInput.value.trim(),
    type: "email"
  });
  verifyButton.disabled = false;
  if (error) {
    showMessage(authMessage, error.message, true);
    return;
  }

  pendingEmail = undefined;
  emailCodeForm.reset();
  if (data.user) initializeApp(data.user);
});

document.querySelector("#use-different-email").addEventListener("click", () => {
  pendingEmail = undefined;
  emailCodeForm.reset();
  emailCodeForm.classList.add("hidden");
  signInForm.classList.remove("hidden");
  showMessage(authMessage, "");
});

document.querySelector("#sign-out").addEventListener("click", async () => {
  const { error } = await supabase.auth.signOut();
  if (error) showMessage(entryMessage, error.message, true);
});

document.querySelector("#edit-display-name").addEventListener("click", () => {
  document.querySelector("#display-name").value = userLabel(currentUser).slice(0, 80);
  showMessage(displayNameMessage, "");
  displayNameDialog.showModal();
});

displayNameForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const displayName = new FormData(displayNameForm).get("displayName").trim();
  if (!displayName || displayName.length > 80) {
    showMessage(displayNameMessage, "Your display name must be between 1 and 80 characters.", true);
    return;
  }

  const submit = document.querySelector("#save-display-name");
  submit.disabled = true;
  showMessage(displayNameMessage, "Saving your name…");
  try {
    const { data, error } = await supabase.auth.updateUser({
      data: { full_name: displayName }
    });
    if (error) {
      showMessage(displayNameMessage, error.message, true);
      return;
    }

    currentUser = data.user;
    showMessage(entryMessage, "Display name updated. New sessions will use it.");
    displayNameDialog.close();
  } catch (error) {
    showMessage(displayNameMessage, error.message, true);
  } finally {
    submit.disabled = false;
  }
});

document.querySelector("#close-display-name-dialog").addEventListener("click", () => displayNameDialog.close());

document.querySelector("#entry-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!activeCircleId) return;
  const form = new FormData(event.currentTarget);
  const pages = Number(form.get("pages"));
  const minutes = Number(form.get("minutes"));
  if (pages === 0 && minutes === 0) {
    showMessage(entryMessage, "Add at least a page or a minute.", true);
    return;
  }

  const submit = event.currentTarget.querySelector('button[type="submit"]');
  submit.disabled = true;
  showMessage(entryMessage, "Saving your session…");
  const format = form.get("format");
  const chapter = format === "audiobook" ? form.get("chapter").trim() : "";
  const { error } = await supabase.from("reading_entries").insert({
    group_id: activeCircleId,
    user_id: currentUser.id,
    reader_name: userLabel(currentUser),
    title: form.get("title").trim(),
    pages,
    minutes,
    format,
    chapter
  });
  submit.disabled = false;
  if (error) {
    showMessage(entryMessage, error.message, true);
    return;
  }

  event.currentTarget.reset();
  showMessage(entryMessage, "Added to your circle!");
  await loadEntries();
});

const formatSelect = document.querySelector("#format");
const audiobookProgressField = document.querySelector("#audiobook-progress-field");

function updateAudiobookField() {
  const isAudiobook = formatSelect.value === "audiobook";
  audiobookProgressField.classList.toggle("hidden", !isAudiobook);
  document.querySelector("#audiobook-progress").disabled = !isAudiobook;
}

formatSelect.addEventListener("change", updateAudiobookField);
updateAudiobookField();

circleSelect.addEventListener("change", async (event) => {
  activeCircleId = event.target.value;
  document.querySelector("#circle-heading").textContent = circles.find((circle) => circle.id === activeCircleId)?.name || "Reading circle";
  try {
    await loadEntries();
    subscribeToEntries();
  } catch (error) {
    showMessage(entryMessage, error.message, true);
  }
});

document.querySelector("#share-code").addEventListener("click", async () => {
  const circle = circles.find((item) => item.id === activeCircleId);
  if (!circle) return;
  const note = document.querySelector("#invite-note");
  try {
    await navigator.clipboard.writeText(circle.invite_code);
    note.textContent = `Invite code ${circle.invite_code} copied — send it to a friend.`;
  } catch {
    note.textContent = `Share this invite code with a friend: ${circle.invite_code}`;
  }
  note.classList.remove("hidden");
});

function openCircleDialog(mode = "create") {
  setDialogMode(mode);
  if (!circleDialog.open) circleDialog.showModal();
}

document.querySelector("#manage-circles").addEventListener("click", () => openCircleDialog());
document.querySelector("#start-circle").addEventListener("click", () => openCircleDialog());

document.querySelector("#circle-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  circleMessage.textContent = "";
  const creating = dialogMode === "create";
  const field = document.querySelector(creating ? "#circle-name" : "#invite-code");
  const rpc = creating ? "create_reading_group" : "join_reading_group";
  const args = creating ? { group_name: field.value.trim() } : { invite_code_input: field.value.trim() };
  const { data, error } = await supabase.rpc(rpc, args);
  if (error) {
    showMessage(circleMessage, error.message, true);
    return;
  }
  try {
    await loadCircles(data);
    circleDialog.close();
    field.value = "";
  } catch (loadError) {
    showMessage(entryMessage, loadError.message, true);
  }
});

document.querySelector("#switch-mode").addEventListener("click", () => {
  setDialogMode(dialogMode === "create" ? "join" : "create");
});

document.querySelector("#close-dialog").addEventListener("click", () => circleDialog.close());

if (!config?.supabaseUrl || !config?.supabaseAnonKey
  || config.supabaseUrl.includes("YOUR_PROJECT_ID")
  || config.supabaseAnonKey.includes("YOUR_SUPABASE_ANON_KEY")) {
  setAuthenticated(false);
  showMessage(authMessage, "Set your Supabase URL and anon key in config.example.js to get started.", true);
} else {
  import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm")
    .then(({ createClient }) => {
    supabase = createClient(
  config.supabaseUrl,
  config.supabaseAnonKey,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storage: window.localStorage,
      flowType: "implicit"
    }
  }
);

supabase.auth.getSession().then(({ data, error }) => {
  if (error) {
    showMessage(authMessage, error.message, true);
    console.error("Authentication error:", error);
    return;
  }

  if (data.session?.user) {
    initializeApp(data.session.user);
  }
});
      supabase.auth.onAuthStateChange((_event, session) => {
        window.setTimeout(() => {
          if (session?.user) initializeApp(session.user);
          else {
            initializedUserId = undefined;
            pendingEmail = undefined;
            emailCodeForm.reset();
            emailCodeForm.classList.add("hidden");
            signInForm.classList.remove("hidden");
            if (realtimeChannel) supabase.removeChannel(realtimeChannel);
            realtimeChannel = undefined;
            setAuthenticated(false);
          }
        }, 0);
      });
    })
    .catch((error) => {
      showMessage(authMessage, `Could not load the sign-in service: ${error.message}`, true);
    });
}
