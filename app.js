import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, collection, addDoc, onSnapshot, query, orderBy } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// Public Firebase config — safe for frontend
const firebaseConfig = {
  apiKey: process.env.apiKey,
  authDomain: process.env.authDomain,
  projectId: process.env.projectId,
  storageBucket: process.env.storageBucket,
  messagingSenderId: process.env.messagingSenderId,
  appId: process.env.appId
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

// Elements
const callLocation = document.getElementById("callLocation");
const callType = document.getElementById("callType");
const callPriority = document.getElementById("callPriority");
const createCallBtn = document.getElementById("createCallBtn");
const callsList = document.getElementById("callsList");

// Add Call
createCallBtn.addEventListener("click", async () => {
  const location = callLocation.value.trim();
  const type = callType.value.trim();
  const priority = callPriority.value;

  if (!location || !type) return alert("Fill out all fields.");

  await addDoc(collection(db, "calls"), {
    location,
    type,
    priority,
    timestamp: new Date()
  });

  callLocation.value = "";
  callType.value = "";
  callPriority.value = "Low";
});

// Listen for calls
const q = query(collection(db, "calls"), orderBy("timestamp", "desc"));
onSnapshot(q, (snapshot) => {
  callsList.innerHTML = "";
  snapshot.forEach((doc) => {
    const call = doc.data();
    const li = document.createElement("li");
    li.textContent = `[${call.priority}] ${call.type} @ ${call.location}`;
    callsList.appendChild(li);
  });
});
