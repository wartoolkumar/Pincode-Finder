// Timers in a worker keep running at full speed when the app tab is in the background.
onmessage = (e) => setTimeout(() => postMessage(e.data.id), e.data.ms);
