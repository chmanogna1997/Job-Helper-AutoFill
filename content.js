// content.js

const WAIT_TIME = 300;
const AUTOFILL_TIMEOUT = 60 * 1000;
const MAX_WAIT = AUTOFILL_TIMEOUT;
const OBSERVER_DELAY = 1800;
const TOAST_ID = "job-helper-status-toast";

let observerTimeout = null;
let isAutofilling = false;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function showStatus(message, type = "info") {
  let toast = document.getElementById(TOAST_ID);

  if (!toast) {
    toast = document.createElement("div");
    toast.id = TOAST_ID;
    document.documentElement.appendChild(toast);
  }

  const colors = {
    info: "#2563eb",
    success: "#15803d",
    error: "#b91c1c"
  };

  toast.textContent = message;
  toast.style.cssText = `
    position: fixed;
    top: 16px;
    right: 16px;
    z-index: 2147483647;
    max-width: 320px;
    padding: 12px 14px;
    border-radius: 8px;
    background: ${colors[type] || colors.info};
    color: white;
    font: 600 13px/1.4 Arial, sans-serif;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.22);
  `;

  if (type !== "info") {
    window.clearTimeout(showStatus.hideTimer);
    showStatus.hideTimer = window.setTimeout(() => {
      toast.remove();
    }, 7000);
  }
}

function withTimeout(task, timeoutMs) {
  return Promise.race([
    task,
    new Promise((_, reject) => {
      window.setTimeout(() => {
        reject(new Error("Autofill timed out after 1 minute."));
      }, timeoutMs);
    })
  ]);
}

function normalize(value) {
  return String(value || "")
    .replace(/\*/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function isVisible(element) {
  if (!element) return false;

  const style = getComputedStyle(element);

  return (
    style.display !== "none" &&
    style.visibility !== "hidden" &&
    element.getClientRects().length > 0
  );
}

function getAllControls(root = document) {
  let controls = [
    ...root.querySelectorAll(
      'input, textarea, select, [contenteditable="true"], [role="combobox"]'
    )
  ];

  for (const node of root.querySelectorAll("*")) {
    if (node.shadowRoot) {
      controls = controls.concat(getAllControls(node.shadowRoot));
    }
  }

  return controls;
}

async function waitForPageReady(timeout = MAX_WAIT) {
  const start = Date.now();

  while (Date.now() - start < timeout) {
    if (getAllControls().filter(isVisible).length > 2) {
      return true;
    }

    await sleep(WAIT_TIME);
  }

  return false;
}

function dispatchValueEvents(element, value) {
  element.dispatchEvent(
    new InputEvent("input", {
      bubbles: true,
      inputType: "insertText",
      data: value
    })
  );
  element.dispatchEvent(new Event("change", { bubbles: true }));
  element.dispatchEvent(new Event("blur", { bubbles: true }));
}

function getValueSetter(element) {
  if (element.tagName === "TEXTAREA") {
    return Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value"
    )?.set;
  }

  if (element.tagName === "INPUT") {
    return Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;
  }

  return null;
}

function hasManualValue(element, targetValue) {
  const current = normalize(
    element.isContentEditable ? element.innerText : element.value
  );
  const target = normalize(targetValue);

  return current && current !== target;
}

function forceValue(element, value) {
  if (!element || element.type === "file" || hasManualValue(element, value)) {
    return false;
  }

  element.focus();

  if (element.isContentEditable) {
    element.innerText = value;
  } else {
    const setter = getValueSetter(element);

    if (setter) {
      setter.call(element, value);
    } else {
      element.value = value;
    }
  }

  dispatchValueEvents(element, value);

  return true;
}

function labelFor(element) {
  if (element.id) {
    const label = document.querySelector(
      `label[for="${CSS.escape(element.id)}"]`
    );

    if (label) return label.innerText;
  }

  return element.closest("label")?.innerText || "";
}

function questionContainer(element) {
  return (
    element.closest(".field, .application-question, .custom-question") ||
    element.closest("fieldset") ||
    element.closest("div")
  );
}

function getCombinedText(element) {
  const container = questionContainer(element);
  const describedBy = (element.getAttribute("aria-describedby") || "")
    .split(/\s+/)
    .map(id => document.getElementById(id)?.innerText || "")
    .join(" ");

  return normalize(`
    ${labelFor(element)}
    ${container?.querySelector("legend")?.innerText || ""}
    ${container?.querySelector("label")?.innerText || ""}
    ${element.placeholder || ""}
    ${element.name || ""}
    ${element.id || ""}
    ${element.getAttribute("aria-label") || ""}
    ${element.getAttribute("data-qa") || ""}
    ${element.getAttribute("data-testid") || ""}
    ${describedBy}
    ${container?.innerText || ""}
  `);
}

function valuesMatch(optionText, targetValue) {
  const text = normalize(optionText);
  const target = normalize(targetValue);

  if (!text || !target || text === "select" || text === "please select") {
    return false;
  }

  return text === target || text.includes(target) || target.includes(text);
}

function chooseNativeSelect(select, value) {
  const option = Array.from(select.options).find(opt =>
    valuesMatch(opt.textContent, value)
  );

  if (!option) return false;

  select.value = option.value;
  select.dispatchEvent(new Event("input", { bubbles: true }));
  select.dispatchEvent(new Event("change", { bubbles: true }));

  return true;
}

function clickMatchingOption(container, value) {
  const candidates = Array.from(
    (container || document).querySelectorAll(
      'label, button, li, [role="option"], [role="radio"], [role="checkbox"]'
    )
  ).filter(isVisible);

  const match = candidates.find(candidate =>
    valuesMatch(candidate.innerText || candidate.textContent, value)
  );

  if (!match) return false;

  match.click();

  return true;
}

function chooseRadioOrCheckbox(element, value) {
  if (element.checked) return true;

  const container =
    element.closest("fieldset") ||
    questionContainer(element) ||
    element.parentElement;

  const targetInput = Array.from(
    container.querySelectorAll('input[type="radio"], input[type="checkbox"]')
  ).find(input => {
    const text = `
      ${labelFor(input)}
      ${input.value || ""}
      ${input.parentElement?.innerText || ""}
    `;

    return valuesMatch(text, value);
  });

  if (!targetInput) return false;

  targetInput.click();
  targetInput.dispatchEvent(new Event("change", { bubbles: true }));

  return true;
}

async function chooseCustomDropdown(element, value) {
  element.click();
  await sleep(400);

  return clickMatchingOption(document, value);
}

async function setFieldValue(element, value) {
  if (!element || value === undefined || value === null || value === "") {
    return false;
  }

  if (element.type === "hidden" || element.disabled || element.readOnly) {
    return false;
  }

  if (element.type === "radio" || element.type === "checkbox") {
    return chooseRadioOrCheckbox(element, value);
  }

  if (element.tagName === "SELECT") {
    return chooseNativeSelect(element, value);
  }

  if (element.getAttribute("role") === "combobox") {
    return chooseCustomDropdown(element, value);
  }

  if (element.tagName === "INPUT" || element.tagName === "TEXTAREA") {
    return forceValue(element, value);
  }

  return false;
}

function getProfileMappings(profile) {
  return [
    {
      patterns: [/first\s*name/, /given\s*name/, /\bfirstname\b/],
      value: profile.firstName
    },
    {
      patterns: [/preferred\s*first\s*name/, /preferred\s*name/],
      value: profile.preferredFirstName || profile.firstName
    },
    {
      patterns: [/last\s*name/, /family\s*name/, /surname/, /\blastname\b/],
      value: profile.lastName
    },
    {
      patterns: [/full\s*name/, /legal\s*name/],
      value: `${profile.firstName} ${profile.lastName}`
    },
    {
      patterns: [/\bemail\b/, /e-mail/],
      value: profile.email
    },
    {
      patterns: [/\bphone\b/, /mobile/, /telephone/],
      value: profile.phone
    },
    {
      patterns: [/linkedin/],
      value: profile.linkedin
    },
    {
      patterns: [/github/, /git\s*hub/, /github\s*profile/],
      value: profile.githubProfile || profile.github
    },
    {
      patterns: [/portfolio/, /personal\s*website/, /\bwebsite\b/],
      value: profile.website || profile.github || profile.linkedin
    },
    {
      patterns: [/medium/, /\bblog\b/],
      value: profile.medium
    },
    {
      patterns: [/street/, /address\s*line\s*1/, /\baddress\b/],
      value: profile.address
    },
    {
      patterns: [/\bcity\b/],
      value: profile.city
    },
    {
      patterns: [/\bstate\b/, /province/, /region/],
      value: profile.state
    },
    {
      patterns: [/\bzip\b/, /postal/],
      value: profile.zip
    },
    {
      patterns: [/\bcountry\b/],
      value: profile.country
    },
    {
      patterns: [/school/, /university/, /college/],
      value: profile.school
    },
    {
      patterns: [/degree/],
      value: profile.degree
    },
    {
      patterns: [/gender/],
      value: profile.gender
    },
    {
      patterns: [/hispanic/, /latino/],
      value: profile.hispanic
    },
    {
      patterns: [/race/, /ethnicity/],
      value: profile.race
    },
    {
      patterns: [/veteran/],
      value: profile.veteran
    },
    {
      patterns: [/disability/],
      value: profile.disability
    },
    {
      patterns: [/authorized.*work/, /legally.*authorized/, /work authorization/],
      value: profile.workAuthorization || "Yes"
    },
    {
      patterns: [/sponsorship/, /visa sponsorship/, /require.*sponsor/],
      value: profile.sponsorship || "No"
    }
  ];
}

async function autofillByLabels(profile) {
  const mappings = getProfileMappings(profile);
  const fields = getAllControls().filter(isVisible);
  let filledCount = 0;

  for (const field of fields) {
    const combined = getCombinedText(field);
    const mapping = mappings.find(item =>
      item.patterns.some(pattern => pattern.test(combined))
    );

    if (!mapping) continue;

    try {
      const filled = await setFieldValue(field, mapping.value);

      if (filled) filledCount += 1;
    } catch (err) {
      console.log("Job Helper field error", err);
    }
  }

  return filledCount;
}

function scrapeJobDetails() {
  let jobTitle = "this position";
  let company = "your company";

  try {
    if (window.location.host.includes("greenhouse.io")) {
      jobTitle =
        document.querySelector("h1")?.innerText ||
        document.querySelector('[data-testid="job-title"]')?.innerText ||
        jobTitle;

      company =
        document.querySelector(".company-logo img")?.alt ||
        document.querySelector('[data-testid="company-name"]')?.innerText ||
        document.title.split("|").pop()?.trim() ||
        company;
    } else if (window.location.host.includes("myworkdayjobs.com")) {
      jobTitle = document.querySelector("h2")?.innerText || jobTitle;
      company = document.title.split("|")[0]?.trim() || company;
    } else {
      jobTitle = document.querySelector("h1")?.innerText || jobTitle;
      company = document.title.split("|").pop()?.trim() || company;
    }
  } catch (err) {
    console.log("Job Helper scrape failed", err);
  }

  return {
    title: jobTitle,
    company,
    url: window.location.href,
    date: new Date().toISOString()
  };
}

async function autoFillForm() {
  if (isAutofilling) {
    return {
      status: "running",
      message: "Autofill is already running."
    };
  }

  isAutofilling = true;
  showStatus("Job Helper: autofill running...", "info");

  try {
    const count = await withTimeout(
      (async () => {
        const ready = await waitForPageReady();

        if (!ready) {
          throw new Error("Page did not finish loading form fields.");
        }

        return autofillByLabels(MY_PROFILE);
      })(),
      AUTOFILL_TIMEOUT
    );

    const message =
      count > 0
        ? `Job Helper: complete. Filled ${count} field(s).`
        : "Job Helper: complete, but no matching fields were found.";

    showStatus(message, count > 0 ? "success" : "error");
    console.log(message);

    return {
      status: count > 0 ? "complete" : "failed",
      count,
      message
    };
  } catch (err) {
    const message = `Job Helper: failed. ${err.message} You can fill manually.`;

    showStatus(message, "error");
    console.log("Job Helper autofill failed", err);

    return {
      status: "failed",
      count: 0,
      message
    };
  } finally {
    isAutofilling = false;
  }
}

function saveAndNotify() {
  const jobInfo = scrapeJobDetails();

  chrome.storage.local.get({ jobs: [] }, data => {
    const jobs = data.jobs;
    const exists = jobs.find(job => {
      return (
        normalize(job.company) === normalize(jobInfo.company) &&
        normalize(job.title) === normalize(jobInfo.title)
      );
    });

    if (exists) {
      const diffDays = Math.ceil(
        Math.abs(new Date() - new Date(exists.date)) / (1000 * 60 * 60 * 24)
      );

      if (diffDays <= 30) {
        alert(`Applied ${diffDays} days ago`);
        return;
      }
    }

    chrome.storage.local.set({
      jobs: [...jobs, jobInfo]
    });
  });
}

document.addEventListener(
  "click",
  event => {
    const text = normalize(event.target?.innerText);
    const submit =
      text.includes("submit") ||
      text.includes("apply") ||
      text.includes("continue");

    if (submit) saveAndNotify();
  },
  true
);

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "manualRun") {
    autoFillForm().then(result => {
      sendResponse(result);
    });

    return true;
  }

  return false;
});

function startObserver() {
  const observer = new MutationObserver(() => {
    clearTimeout(observerTimeout);

    observerTimeout = setTimeout(() => {
      autoFillForm();
    }, OBSERVER_DELAY);
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true
  });
}

(async () => {
  await autoFillForm();
  startObserver();
})();
