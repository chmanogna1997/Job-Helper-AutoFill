document.addEventListener(
  "DOMContentLoaded",
  () => {
    updateJobCount();
    setStatus("Ready", "idle");
  }
);

function setStatus(
  message,
  state
) {

  const status =
    document.getElementById(
      "status"
    );

  status.innerText =
    message;

  status.className =
    `status ${state}`;
}

function updateJobCount() {

  chrome.storage.local.get(
    { jobs: [] },

    data => {

      document.getElementById(
        "jobCount"
      ).innerText = data.jobs.length;
    }
  );
}

document
  .getElementById("runBtn")
  .addEventListener(
    "click",

    async () => {

      const runButton =
        document.getElementById(
          "runBtn"
        );

      runButton.disabled =
        true;

      setStatus(
        "Autofill running...",
        "running"
      );

      const [tab] =
        await chrome.tabs.query({
          active: true,
          currentWindow: true
        });

      chrome.tabs.sendMessage(
        tab.id,

        { action: "manualRun" },

        response => {

          if (
            chrome.runtime.lastError
          ) {

            alert(
              "Refresh the page first then try again."
            );

            setStatus(
              "Failed to start. Refresh the page.",
              "failed"
            );

            runButton.disabled =
              false;

          } else {

            const running =
              response?.status ===
              "running";

            const failed =
              response?.status ===
              "failed";

            setStatus(
              response?.message ||
                (
                  running
                    ? "Autofill is already running."
                    : failed
                    ? "Autofill failed. Fill manually."
                    : "Autofill complete."
                ),
              running
                ? "running"
                : failed
                ? "failed"
                : "complete"
            );

            runButton.disabled =
              false;
          }
        }
      );
    }
  );

document
  .getElementById("exportBtn")
  .addEventListener(
    "click",

    () => {

      chrome.storage.local.get(
        { jobs: [] },

        data => {

          if (
            data.jobs.length === 0
          ) {

            alert(
              "No jobs saved."
            );

            return;
          }

          let csv =
            "Company,Title,Date,URL\n";

          data.jobs.forEach(job => {

            const date =
              new Date(
                job.date
              ).toLocaleDateString();

            csv +=
              `"${job.company}","${job.title}","${date}","${job.url}"\n`;
          });

          const blob =
            new Blob(
              [csv],
              {
                type:
                  "text/csv"
              }
            );

          const url =
            URL.createObjectURL(blob);

          const a =
            document.createElement("a");

          a.href = url;

          a.download =
            "job_applications.csv";

          a.click();
        }
      );
    }
  );
