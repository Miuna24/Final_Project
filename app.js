(() => {
  const isMain = document.body.dataset.mode === "main";
  const isPlanetPage = document.body.dataset.planetPage === "true";
  const planetDefinitions = {
    home: { name: "Home Planet", image: "/Art_101_Land.png" },
    northwest: { name: "Northwest Planet", image: "/Art_101_Land.png" },
    northeast: { name: "Northeast Planet", image: "/Art_101_Land.png" },
    southwest: { name: "Southwest Planet", image: "/Art_101_Land.png" },
    southeast: { name: "Southeast Planet", image: "/Art_101_Land.png" },
  };
  const planetPath = /^\/planet-([a-z]+)\.html$/.exec(window.location.pathname);
  const requestedPlanetId = document.body.dataset.planetId ||
    (planetPath ? planetPath[1] : new URLSearchParams(window.location.search).get("planet"));
  const currentPlanetId = isPlanetPage ? requestedPlanetId : null;
  if (isPlanetPage && !Object.prototype.hasOwnProperty.call(planetDefinitions, currentPlanetId)) {
    window.location.replace("/");
    return;
  }

  const canvas = document.querySelector("#water");
  const context = canvas.getContext("2d");
  const planetSceneElements = new Map(
    [...document.querySelectorAll(".space-scene__planet[data-planet-id]")]
      .map((element) => [element.dataset.planetId, element]),
  );
  const planetHitMasks = new Map();
  const planetEntryLayer = document.querySelector("#planet-entry-layer");
  const planetEntryButtons = new Map(
    [...document.querySelectorAll(".planet-entry[data-planet-entry]")]
      .map((button) => [button.dataset.planetEntry, button]),
  );
  const planetNavigationHint = document.querySelector("#planet-navigation-hint");
  const planetPage = document.querySelector("#planet-page");
  const planetPageImage = document.querySelector("#planet-page-image");
  const planetPageName = document.querySelector("#planet-page-name");
  const seeAllPlanetsButton = document.querySelector("#see-all-planets");
  const characterCreator = document.querySelector("#character-creator");
  const characterDrawingCanvas = document.querySelector("#character-drawing");
  const characterUndoButton = document.querySelector("#character-undo");
  const characterClearButton = document.querySelector("#character-clear");
  const characterContinueButton = document.querySelector("#character-continue");
  const characterColorButtons = document.querySelectorAll(".character-color");
  const shapeSource = document.querySelector("#shape-source");
  const shapeFrameCanvas = shapeSource ? document.createElement("canvas") : null;
  if (shapeFrameCanvas) {
    shapeFrameCanvas.width = 320;
    shapeFrameCanvas.height = 180;
  }
  const shapeFrameContext = shapeFrameCanvas
    ? shapeFrameCanvas.getContext("2d", { willReadFrequently: true })
    : null;
  if (shapeFrameCanvas && !shapeFrameContext) {
    console.error("Could not prepare the floating video shapes: 2D canvas is unavailable.");
  }
  const shapeTokens = document.querySelectorAll(".shape-token");
  const floatingStarArtwork = document.querySelectorAll(".floating-star-art");
  const characterStorageKey = "lumen-tide-character-v1";
  const characterSetupStorageKey = "lumen-tide-character-setup-v1";
  const maxAvatarDataUrlLength = 30000;
  const random = (min, max) => min + Math.random() * (max - min);
  let shapeFrameTime = -1;
  let characterContext = null;
  let characterPointerId = null;
  let previousCharacterPoint = null;
  let characterColor = "#c8f2ff";
  let hasCharacterDrawing = false;
  let characterBaseImage = null;
  let currentCharacterStroke = null;
  const characterStrokes = [];

  if (floatingStarArtwork.length > 0) {
    const source = new Image();
    source.onload = () => {
      const artworkCanvas = document.createElement("canvas");
      artworkCanvas.width = 512;
      artworkCanvas.height = 512;
      const artworkContext = artworkCanvas.getContext("2d", { willReadFrequently: true });
      if (!artworkContext) {
        console.error("Could not prepare floating star artwork: 2D canvas is unavailable.");
        return;
      }

      artworkContext.drawImage(source, 0, 0, artworkCanvas.width, artworkCanvas.height);
      const imageData = artworkContext.getImageData(0, 0, artworkCanvas.width, artworkCanvas.height);
      for (let i = 0; i < imageData.data.length; i += 4) {
        const red = imageData.data[i];
        const green = imageData.data[i + 1];
        const blue = imageData.data[i + 2];
        const chroma = (Math.max(red, green, blue) - Math.min(red, green, blue)) / 255;
        const alpha = Math.max(0, Math.min(1, (chroma - .035) / .6));
        imageData.data[i + 3] = Math.round(imageData.data[i + 3] * alpha);
      }
      artworkContext.putImageData(imageData, 0, 0);
      const transparentArtwork = artworkCanvas.toDataURL("image/png");
      floatingStarArtwork.forEach((image) => {
        image.src = transparentArtwork;
      });
    };
    source.onerror = () => console.error("Could not load floating star artwork.");
    source.src = floatingStarArtwork[0].src;
  }

  let width = 0;
  let height = 0;
  let pixelRatio = 1;
  let socket;
  let clientId = "";
  let frame = 0;
  let lastTrailSent = 0;
  let pointer = null;
  let starDrag = null;
  let participantCount = 1;
  let activity = 0;
  let audioContext = null;
  let audioMasterGain = null;
  let ambientGain = null;
  let lastAmbientUpdate = 0;
  let stringMotion = 0;
  let lastPianoNoteAt = 0;
  let localAvatarData = null;
  let localAvatarImage = null;
  const parts = new Map();
  const bursts = [];
  const floatingStars = [];
  const ambientOscillators = [];
  const participantAvatars = new Map();
  const participantLocations = new Map();
  const planetEntryPositions = new Map();
  let activePlanetEntryId = null;
  const shapeMorphs = new WeakMap();
  const transfers = new Map();

  if (seeAllPlanetsButton) {
    seeAllPlanetsButton.addEventListener("click", () => {
      const showingPlanets = document.body.classList.toggle("show-all-planets");
      seeAllPlanetsButton.setAttribute("aria-pressed", String(showingPlanets));
      seeAllPlanetsButton.textContent = showingPlanets ? "Restore" : "See All Planets";
    });
  }

  function isAvatarDataUrl(value) {
    return typeof value === "string" &&
      value.length <= maxAvatarDataUrlLength &&
      /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
  }

  function readSavedAvatar() {
    let savedAvatar = null;
    try {
      savedAvatar = window.localStorage.getItem(characterStorageKey);
    } catch (error) {
      console.error("Could not read the saved character from this device.", error);
    }
    if (savedAvatar !== null && !isAvatarDataUrl(savedAvatar)) {
      console.warn("The saved character was invalid; draw a new one to continue.");
    }
    return savedAvatar;
  }

  function setLocalAvatar(data) {
    localAvatarData = data;
    const image = new Image();
    image.addEventListener("load", () => {
      localAvatarImage = image;
    }, { once: true });
    image.addEventListener("error", () => console.error("Could not load the saved character."), { once: true });
    image.src = data;
  }

  function initializePlanetPage() {
    if (!planetPage || !currentPlanetId) return;
    const planet = planetDefinitions[currentPlanetId];
    const pageHeading = planetPageName.dataset.pageTitle || planet.name;
    planetPageImage.src = planet.image;
    planetPageImage.alt = "A starry meadow with trees, flowers, and a rock.";
    planetPageName.textContent = pageHeading;
    document.title = `${pageHeading} | Stars of Dreams`;
    planetPage.hidden = false;
  }

  function initializeNorthwestTextDismissal() {
    if (currentPlanetId !== "northwest" || !planetPage) return;
    const content = planetPage.querySelector(".planet-page__content");
    if (!content) return;

    const dismissText = (event) => {
      if (event.target instanceof Element && event.target.closest(".planet-page__back")) return;
      content.classList.add("is-dismissed");
      content.setAttribute("aria-hidden", "true");
      planetPage.removeEventListener("pointerdown", dismissText);
    };
    planetPage.addEventListener("pointerdown", dismissText);
  }

  function initializeNortheastTextDismissal() {
    if (currentPlanetId !== "northeast" || !planetPage) return;
    const content = planetPage.querySelector(".planet-page__content");
    if (!content) return;

    const dismissText = () => {
      content.classList.add("is-dismissed");
      content.setAttribute("aria-hidden", "true");
      planetPage.removeEventListener("click", dismissText);
    };
    planetPage.addEventListener("click", dismissText);
  }

  function initializeSoutheastTextDismissal() {
    if (currentPlanetId !== "southeast" || !planetPage) return;
    const content = planetPage.querySelector(".planet-page__content");
    const garden = planetPage.querySelector(".planet-southeast-garden");
    const status = planetPage.querySelector("#planet-southeast-status");
    if (!content || !garden || !status) return;

    const revealPlanting = () => {
      garden.classList.add("is-revealed");
      garden.removeAttribute("aria-hidden");
      status.classList.add("is-revealed");
      status.removeAttribute("aria-hidden");
      status.textContent = "The words disappeared. Tap the seed to plant it.";
    };

    const dismissText = (event) => {
      if (event.target instanceof Element && event.target.closest(".planet-page__back")) return;
      const revealAfterFade = (transitionEvent) => {
        if (transitionEvent.target !== content || transitionEvent.propertyName !== "opacity") return;
        content.removeEventListener("transitionend", revealAfterFade);
        revealPlanting();
      };
      content.addEventListener("transitionend", revealAfterFade);
      content.classList.add("is-dismissed");
      content.setAttribute("aria-hidden", "true");
      planetPage.removeEventListener("click", dismissText);
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        content.removeEventListener("transitionend", revealAfterFade);
        revealPlanting();
      }
    };
    planetPage.addEventListener("click", dismissText);
  }

  function initializeNortheastNaturePopups() {
    if (currentPlanetId !== "northeast" || !planetPage) return;
    const hotspots = [...planetPage.querySelectorAll(".planet-nature-hotspot")];
    if (hotspots.length === 0) {
      console.error("Could not find the northeast nature hotspots.");
      return;
    }

    hotspots.forEach((hotspot) => {
      const popup = document.getElementById(hotspot.dataset.popupId);
      if (!(popup instanceof HTMLDialogElement)) {
        console.error(`Could not find the popup for ${hotspot.getAttribute("aria-label")}.`);
        return;
      }

      hotspot.addEventListener("click", () => popup.showModal());
    });

    const positionHotspots = () => {
      if (!planetPageImage.naturalWidth || !planetPageImage.naturalHeight) return;
      const scale = Math.max(
        planetPage.clientWidth / planetPageImage.naturalWidth,
        planetPage.clientHeight / planetPageImage.naturalHeight,
      );
      const imageLeft = (planetPage.clientWidth - planetPageImage.naturalWidth * scale) / 2;
      const imageTop = (planetPage.clientHeight - planetPageImage.naturalHeight * scale) / 2;

      hotspots.forEach((hotspot) => {
        hotspot.style.left = `${imageLeft + Number(hotspot.dataset.x) * scale}px`;
        hotspot.style.top = `${imageTop + Number(hotspot.dataset.y) * scale}px`;
        hotspot.style.width = `${Number(hotspot.dataset.width) * scale}px`;
        hotspot.style.height = `${Number(hotspot.dataset.height) * scale}px`;
      });
    };

    if (planetPageImage.complete) {
      positionHotspots();
    } else {
      planetPageImage.addEventListener("load", positionHotspots, { once: true });
    }
    window.addEventListener("resize", positionHotspots);
  }

  function initializeSoutheastPlanting() {
    if (currentPlanetId !== "southeast" || !planetPage) return;
    const seed = planetPage.querySelector(".planet-southeast-garden__seed");
    const soil = planetPage.querySelector(".planet-southeast-garden__soil");
    const flower = planetPage.querySelector(".planet-southeast-garden__flower");
    const status = planetPage.querySelector("#planet-southeast-status");
    if (!seed || !soil || !flower || !status) return;

    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const showPlantedSeed = () => {
      seed.hidden = true;
      soil.hidden = false;
      status.textContent = "The seed is planted. Tap the soil to water it.";
      soil.focus();
    };
    const finishBloom = () => {
      flower.classList.remove("is-growing");
      flower.classList.add("is-grown");
      soil.hidden = true;
      status.textContent = "Your flower has bloomed.";
      status.focus();
    };

    seed.addEventListener("click", () => {
      seed.disabled = true;
      status.textContent = "Planting the seed...";
      if (prefersReducedMotion) {
        showPlantedSeed();
        return;
      }

      seed.classList.add("is-planting");
      seed.addEventListener("animationend", showPlantedSeed, { once: true });
    });

    soil.addEventListener("click", () => {
      soil.disabled = true;
      flower.hidden = false;
      status.textContent = "Watering the seed...";
      if (prefersReducedMotion) {
        finishBloom();
        return;
      }

      soil.classList.add("is-watering");
      window.requestAnimationFrame(() => flower.classList.add("is-growing"));
      flower.addEventListener("animationend", finishBloom, { once: true });
    });
  }

  function initializeNorthwestSorting() {
    if (currentPlanetId !== "northwest" || !planetPage) return;
    const items = [...planetPage.querySelectorAll(".planet-page__ground-item[data-sort-item]")];
    const bins = [...planetPage.querySelectorAll(".planet-page__bin-target[data-sort-bin]")];
    const status = planetPage.querySelector("#planet-sorting-status");
    if (!status || items.length === 0 || bins.length === 0) return;

    const validBinsForItem = { jar: ["blue"], paper: ["green", "blue"], wrapper: ["red"], can: ["green"] };
    const itemNames = { jar: "jar", paper: "paper", wrapper: "wrapper", can: "can" };
    const binNames = { red: "red trash bin", green: "green recycling bin", blue: "blue reusable bin" };
    let selectedItem = null;
    let sortedCount = 0;

    for (const item of items) {
      item.addEventListener("click", () => {
        if (item.disabled || item.hidden) return;
        if (selectedItem === item) {
          item.classList.remove("is-selected");
          item.setAttribute("aria-pressed", "false");
          selectedItem = null;
          status.textContent = `Set the ${itemNames[item.dataset.sortItem]} down. Tap an item to pick it up.`;
          return;
        }

        if (selectedItem) {
          selectedItem.classList.remove("is-selected");
          selectedItem.setAttribute("aria-pressed", "false");
        }
        selectedItem = item;
        item.classList.add("is-selected");
        item.setAttribute("aria-pressed", "true");
        const validBinNames = validBinsForItem[item.dataset.sortItem].map((bin) => binNames[bin]);
        status.textContent = `Picked up the ${itemNames[item.dataset.sortItem]}. Tap the ${validBinNames.join(" or the ")}.`;
      });
    }

    for (const bin of bins) {
      bin.addEventListener("click", () => {
        if (!selectedItem) {
          status.textContent = "Pick up an item first, then choose a bin.";
          return;
        }

        const item = selectedItem;
        const itemName = itemNames[item.dataset.sortItem];
        const validBins = validBinsForItem[item.dataset.sortItem];
        if (!validBins.includes(bin.dataset.sortBin)) {
          const validBinNames = validBins.map((validBin) => binNames[validBin]);
          status.textContent = `The ${itemName} belongs in the ${validBinNames.join(" or the ")}. Try again.`;
          bin.classList.remove("is-rejected");
          void bin.offsetWidth;
          bin.classList.add("is-rejected");
          window.setTimeout(() => bin.classList.remove("is-rejected"), 400);
          return;
        }

        const itemBounds = item.getBoundingClientRect();
        const binBounds = bin.getBoundingClientRect();
        const throwX = binBounds.left + binBounds.width / 2 - (itemBounds.left + itemBounds.width / 2);
        const throwY = binBounds.top + binBounds.height / 2 - (itemBounds.top + itemBounds.height / 2);
        item.classList.remove("is-selected");
        item.setAttribute("aria-pressed", "false");
        item.disabled = true;
        selectedItem = null;
        sortedCount += 1;
        status.textContent = sortedCount === items.length
          ? "All items sorted! Thanks for caring for the planet."
          : `The ${itemName} is in the ${binNames[bin.dataset.sortBin]}.`;

        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          item.hidden = true;
          return;
        }

        const animation = item.animate([
          { translate: "0 0", scale: "1", opacity: 1, offset: 0 },
          { translate: `${throwX * .65}px ${throwY * .65 - 42}px`, scale: ".72", opacity: 1, offset: .7 },
          { translate: `${throwX}px ${throwY}px`, scale: ".08", opacity: 0, offset: 1 },
        ], {
          duration: 520,
          easing: "cubic-bezier(.16, .76, .32, 1)",
          fill: "forwards",
        });
        animation.addEventListener("finish", () => {
          item.hidden = true;
        }, { once: true });
      });
    }
  }

  for (const [planetId, button] of planetEntryButtons) {
    button.addEventListener("click", () => {
      window.location.assign(`/planet-${encodeURIComponent(planetId)}.html`);
    });
  }

  function setParticipantAvatar(participantId, data) {
    if (typeof participantId !== "string" || !isAvatarDataUrl(data)) {
      console.warn("Ignored invalid character image received by the shared display.");
      return;
    }

    const image = new Image();
    image.addEventListener("load", () => {
      participantAvatars.set(participantId, image);
    }, { once: true });
    image.addEventListener("error", () => console.error("Could not load a participant character."), { once: true });
    image.src = data;
  }

  function characterPoint(event) {
    const bounds = characterDrawingCanvas.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) * characterDrawingCanvas.width / bounds.width,
      y: (event.clientY - bounds.top) * characterDrawingCanvas.height / bounds.height,
    };
  }

  function drawCharacterStroke(stroke) {
    const [firstPoint, ...remainingPoints] = stroke.points;
    characterContext.strokeStyle = stroke.color;
    characterContext.fillStyle = stroke.color;
    characterContext.lineWidth = 20;
    characterContext.lineCap = "round";
    characterContext.lineJoin = "round";
    if (remainingPoints.length === 0) {
      characterContext.beginPath();
      characterContext.arc(firstPoint.x, firstPoint.y, 10, 0, Math.PI * 2);
      characterContext.fill();
      return;
    }

    characterContext.beginPath();
    characterContext.moveTo(firstPoint.x, firstPoint.y);
    for (const point of remainingPoints) {
      characterContext.lineTo(point.x, point.y);
    }
    characterContext.stroke();
  }

  function redrawCharacterDrawing() {
    characterContext.clearRect(0, 0, characterDrawingCanvas.width, characterDrawingCanvas.height);
    if (characterBaseImage) {
      characterContext.drawImage(characterBaseImage, 0, 0, characterDrawingCanvas.width, characterDrawingCanvas.height);
    }
    characterStrokes.forEach(drawCharacterStroke);
    hasCharacterDrawing = Boolean(characterBaseImage) || characterStrokes.length > 0;
    characterContinueButton.disabled = !hasCharacterDrawing;
    characterUndoButton.disabled = characterStrokes.length === 0;
  }

  function finishCharacterDrawing() {
    if (!hasCharacterDrawing || !characterContext || !characterCreator) return;

    const avatarCanvas = document.createElement("canvas");
    avatarCanvas.width = 128;
    avatarCanvas.height = 128;
    const avatarContext = avatarCanvas.getContext("2d");
    if (!avatarContext) {
      console.error("Could not prepare the character image: 2D canvas is unavailable.");
      return;
    }
    avatarContext.drawImage(characterDrawingCanvas, 0, 0, avatarCanvas.width, avatarCanvas.height);
    const data = avatarCanvas.toDataURL("image/png");
    if (!isAvatarDataUrl(data)) {
      console.error("The character image is too large to share.");
      return;
    }

    setLocalAvatar(data);
    let avatarSaved = false;
    try {
      window.localStorage.setItem(characterStorageKey, data);
      avatarSaved = true;
    } catch (error) {
      console.error("Could not save the character on this device.", error);
    }
    if (avatarSaved) {
      try {
        window.localStorage.setItem(characterSetupStorageKey, "complete");
      } catch (error) {
        console.error("Could not save character setup status on this device.", error);
      }
    }

    characterCreator.classList.add("is-dismissed");
    characterCreator.setAttribute("aria-hidden", "true");
    window.setTimeout(() => {
      characterCreator.hidden = true;
    }, 450);
    send({ type: "avatar", data });
  }

  function initializeCharacterCreator() {
    if (isMain || !characterCreator || !characterDrawingCanvas) return;
    characterContext = characterDrawingCanvas.getContext("2d");
    if (!characterContext) {
      console.error("Could not initialize character drawing: 2D canvas is unavailable.");
      characterCreator.hidden = true;
      return;
    }

    const savedAvatar = readSavedAvatar();
    let setupComplete = false;
    try {
      setupComplete = window.localStorage.getItem(characterSetupStorageKey) === "complete";
    } catch (error) {
      console.error("Could not read character setup status from this device.", error);
    }
    const navigationEntries = window.performance.getEntriesByType("navigation");
    const isPageRefresh = navigationEntries.length > 0 && navigationEntries[0].type === "reload";
    if (isAvatarDataUrl(savedAvatar) && setupComplete && !isPageRefresh) {
      setLocalAvatar(savedAvatar);
      characterCreator.hidden = true;
      characterCreator.setAttribute("aria-hidden", "true");
      return;
    }

    characterContinueButton.disabled = true;
    characterUndoButton.disabled = true;
    if (isAvatarDataUrl(savedAvatar)) {
      setLocalAvatar(savedAvatar);
      characterDrawingCanvas.style.pointerEvents = "none";
      characterDrawingCanvas.setAttribute("aria-disabled", "true");
      const savedImage = new Image();
      savedImage.addEventListener("load", () => {
        characterBaseImage = savedImage;
        characterContext.drawImage(savedImage, 0, 0, characterDrawingCanvas.width, characterDrawingCanvas.height);
        hasCharacterDrawing = true;
        characterContinueButton.disabled = false;
        characterDrawingCanvas.style.pointerEvents = "";
        characterDrawingCanvas.removeAttribute("aria-disabled");
      }, { once: true });
      savedImage.addEventListener("error", () => {
        console.error("Could not load the saved character for editing.");
        characterDrawingCanvas.style.pointerEvents = "";
        characterDrawingCanvas.removeAttribute("aria-disabled");
      }, { once: true });
      savedImage.src = savedAvatar;
    }

    characterDrawingCanvas.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      characterPointerId = event.pointerId;
      characterDrawingCanvas.setPointerCapture(event.pointerId);
      previousCharacterPoint = characterPoint(event);
      currentCharacterStroke = { color: characterColor, points: [previousCharacterPoint] };
      characterStrokes.push(currentCharacterStroke);
      characterContext.strokeStyle = characterColor;
      characterContext.fillStyle = characterColor;
      characterContext.lineWidth = 20;
      characterContext.lineCap = "round";
      characterContext.lineJoin = "round";
      characterContext.beginPath();
      characterContext.arc(previousCharacterPoint.x, previousCharacterPoint.y, 10, 0, Math.PI * 2);
      characterContext.fill();
      hasCharacterDrawing = true;
      characterContinueButton.disabled = false;
      characterUndoButton.disabled = false;
    });
    characterDrawingCanvas.addEventListener("pointermove", (event) => {
      if (event.pointerId !== characterPointerId || !previousCharacterPoint) return;
      event.preventDefault();
      const point = characterPoint(event);
      currentCharacterStroke.points.push(point);
      characterContext.strokeStyle = characterColor;
      characterContext.lineWidth = 20;
      characterContext.beginPath();
      characterContext.moveTo(previousCharacterPoint.x, previousCharacterPoint.y);
      characterContext.lineTo(point.x, point.y);
      characterContext.stroke();
      previousCharacterPoint = point;
    });
    const stopCharacterDrawing = (event) => {
      if (event.pointerId !== characterPointerId) return;
      characterPointerId = null;
      previousCharacterPoint = null;
      currentCharacterStroke = null;
    };
    characterDrawingCanvas.addEventListener("pointerup", stopCharacterDrawing);
    characterDrawingCanvas.addEventListener("pointercancel", stopCharacterDrawing);
    characterUndoButton.addEventListener("click", () => {
      if (characterStrokes.length === 0) return;
      characterStrokes.pop();
      currentCharacterStroke = null;
      redrawCharacterDrawing();
    });
    characterClearButton.addEventListener("click", () => {
      characterContext.clearRect(0, 0, characterDrawingCanvas.width, characterDrawingCanvas.height);
      characterBaseImage = null;
      characterStrokes.length = 0;
      currentCharacterStroke = null;
      hasCharacterDrawing = false;
      characterContinueButton.disabled = true;
      characterUndoButton.disabled = true;
    });
    characterColorButtons.forEach((button) => {
      button.addEventListener("click", () => {
        characterColor = button.dataset.color;
        characterColorButtons.forEach((option) => option.classList.toggle("is-selected", option === button));
      });
    });
    characterContinueButton.addEventListener("click", finishCharacterDrawing);
  }

  function avatarForContact(contactId) {
    if (!isMain) return localAvatarImage;
    const separator = contactId.indexOf(":");
    return separator === -1 ? null : participantAvatars.get(contactId.slice(0, separator));
  }

  function drawAvatarAt(image, x, y, alpha, hue) {
    if (!image || !image.complete || image.naturalWidth === 0) return;
    const size = Math.min(54, Math.max(34, width * .065));
    context.save();
    context.globalAlpha = alpha;
    context.shadowColor = `hsla(${hue}, 100%, 78%, .8)`;
    context.shadowBlur = 12;
    context.drawImage(image, x - size / 2, y - size / 2, size, size);
    context.restore();
  }

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    width = Math.max(1, bounds.width);
    height = Math.max(1, bounds.height);
    pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    for (const [planetId, anchor] of planetEntryPositions) {
      positionPlanetEntry(planetId, anchor);
    }

    if (!isMain && floatingStars.length === 0) {
      for (let i = 0; i < 19; i += 1) {
        floatingStars.push(makeStar(random(.045, .955), random(.02, .98)));
      }
    }
  }

  function makeStar(x, y, options = {}) {
    return {
      x,
      y,
      size: options.size || random(2.2, 4.2),
      phase: random(0, Math.PI * 2),
      speed: random(.08, .22),
      drift: random(-.004, .004),
      brightness: options.brightness || random(.42, .95),
      hue: options.hue || 201,
      incoming: Boolean(options.incoming),
    };
  }

  function transformShape(button) {
    if (button.disabled) return;
    const bounds = button.getBoundingClientRect();
    const x = (bounds.left + bounds.width / 2) / width;
    const y = (bounds.top + bounds.height / 2) / height;
    button.disabled = true;
    button.classList.add("is-transforming");
    shapeMorphs.set(button, performance.now());

    const finishTransform = () => {
      button.remove();
      floatingStars.push(makeStar(x, y, { size: 12, hue: 49, brightness: 1 }));
    };

    const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 820;
    window.setTimeout(finishTransform, duration);
  }

  for (const shapeToken of shapeTokens) {
    shapeToken.addEventListener("click", () => transformShape(shapeToken));
  }

  function drawStar(x, y, radius, rotation, alpha, color) {
    context.save();
    context.translate(x, y);
    context.rotate(rotation);
    context.globalAlpha = alpha;
    context.fillStyle = color;
    context.shadowColor = color;
    context.shadowBlur = radius * 3.5;
    context.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const angle = (Math.PI / 4) * i;
      const length = i % 2 === 0 ? radius : radius * .28;
      const px = Math.cos(angle) * length;
      const py = Math.sin(angle) * length;
      if (i === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    }
    context.closePath();
    context.fill();
    context.restore();
  }

  function activeParticipants() {
    return Math.max(1, participantCount - (isMain ? 1 : 0));
  }

  function activeTouches(time) {
    let count = 0;
    for (const part of parts.values()) {
      if (part.releasedAt === null && time - part.updated <= 450) count += 1;
    }
    return count;
  }

  function stir(amount) {
    if (isMain) activity = Math.min(1, activity + amount);
  }

  function removeAudioActivationListeners() {
    window.removeEventListener("pointerdown", activateAudio);
    window.removeEventListener("keydown", activateAudio);
  }

  function activateAudio() {
    if (!isMain) return;
    if (!audioContext) {
      const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextConstructor) {
        console.error("Atmospheric audio is unavailable: Web Audio is not supported.");
        removeAudioActivationListeners();
        return;
      }

      try {
        audioContext = new AudioContextConstructor();
      } catch (error) {
        console.error("Could not initialize atmospheric audio.", error);
        return;
      }

      audioMasterGain = audioContext.createGain();
      audioMasterGain.gain.value = .42;
      audioMasterGain.connect(audioContext.destination);
      ambientGain = audioContext.createGain();
      ambientGain.gain.value = .0001;
      ambientGain.connect(audioMasterGain);

      for (const [frequency, level] of [[110, .55], [164.81, .3], [220, .15]]) {
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        oscillator.type = "sine";
        oscillator.frequency.value = frequency;
        gain.gain.value = level;
        oscillator.connect(gain);
        gain.connect(ambientGain);
        oscillator.start();
        ambientOscillators.push(oscillator);
      }
    }

    if (audioContext.state === "running") {
      removeAudioActivationListeners();
      return;
    }
    audioContext.resume().then(
      removeAudioActivationListeners,
      (error) => console.error("Could not start atmospheric audio.", error),
    );
  }

  function updateAmbientAudio(time) {
    if (!audioContext || audioContext.state !== "running" || time - lastAmbientUpdate < 100) return;
    lastAmbientUpdate = time;
    const energy = Math.min(1, activity + activeTouches(time) * .15);
    const now = audioContext.currentTime;
    ambientGain.gain.setTargetAtTime(.022 + energy * .016, now, .35);
    const pitchShift = 1 + energy * .035;
    const baseFrequencies = [110, 164.81, 220];
    ambientOscillators.forEach((oscillator, index) => {
      oscillator.frequency.setTargetAtTime(baseFrequencies[index] * pitchShift, now, .45);
    });
  }

  function playPianoNote(intensity, x, hue) {
    if (!audioContext || audioContext.state !== "running" || intensity < .09) return;
    const time = performance.now();
    if (time - lastPianoNoteAt < 320 - intensity * 170) return;
    lastPianoNoteAt = time;

    const notes = [261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25];
    const positionX = Math.max(0, Math.min(.999, x));
    const colorOffset = Math.round((hue - 210) / 60);
    const noteIndex = (Math.floor(positionX * notes.length) + colorOffset + notes.length * 2) % notes.length;
    const frequency = notes[noteIndex];
    const now = audioContext.currentTime;
    const envelope = audioContext.createGain();
    envelope.gain.setValueAtTime(.0001, now);
    envelope.gain.exponentialRampToValueAtTime(.045 + intensity * .045, now + .01);
    envelope.gain.exponentialRampToValueAtTime(.0001, now + .55);

    if (typeof audioContext.createStereoPanner === "function") {
      const panner = audioContext.createStereoPanner();
      panner.pan.setValueAtTime(positionX * 2 - 1, now);
      envelope.connect(panner);
      panner.connect(audioMasterGain);
    } else {
      envelope.connect(audioMasterGain);
    }

    for (const [ratio, level] of [[1, 1], [2, .32], [3.01, .13], [4.02, .05]]) {
      const oscillator = audioContext.createOscillator();
      const partialGain = audioContext.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(frequency * ratio, now);
      partialGain.gain.value = level;
      oscillator.connect(partialGain);
      partialGain.connect(envelope);
      oscillator.start(now);
      oscillator.stop(now + .6);
    }
  }

  function smoothStep(value) {
    const t = Math.max(0, Math.min(1, value));
    return t * t * (3 - 2 * t);
  }

  function partFade(part, time) {
    if (part.releasedAt !== null) {
      return 1 - smoothStep((time - part.releasedAt) / 420);
    }
    const idle = time - part.updated - 450;
    return idle > 0 ? 1 - smoothStep(idle / 500) : 1;
  }

  function updateParts(delta) {
    const easing = 1 - Math.exp(-delta / (isMain ? 55 : 65));
    for (const part of parts.values()) {
      part.x += (part.targetX - part.x) * easing;
      part.y += (part.targetY - part.y) * easing;
    }
  }

  function currentParting(x, y, time, lineIndex) {
    let displacement = 0;
    for (const [contactId, part] of parts) {
      const fade = partFade(part, time);
      if (fade <= 0) {
        parts.delete(contactId);
        continue;
      }
      const offsetX = x - part.x * width;
      const offsetY = y - part.y * height;
      const radiusX = Math.max(30, Math.min(62, width * .075));
      const radiusY = Math.max(55, Math.min(150, height * .11));
      if (Math.abs(offsetX) > radiusX * 2.8 || Math.abs(offsetY) > radiusY * 4) continue;

      const offsetJitter = Math.sin(lineIndex * 1.7) * radiusX * .015;
      const side = Math.tanh((offsetX + offsetJitter) / (radiusX * .22));
      const crossSection = Math.exp(-.5 * (offsetX / radiusX) ** 2);
      const verticalFlow = offsetY < 0
        ? smoothStep((offsetY + radiusY * 2) / (radiusY * 2))
        : 1 - smoothStep(offsetY / (radiusY * 3));
      displacement += side * crossSection * verticalFlow * fade * radiusX * 1.7;
    }
    return Math.max(-width * .24, Math.min(width * .24, displacement));
  }

  function drawWater(time) {
    const center = width * .5;
    const energy = isMain ? Math.min(1, activity + activeTouches(time) * .15) : 0;
    const flowWidth = width * (isMain ? 1.22 : 1.18);
    const density = Math.max(
      isMain ? 108 : 88,
      Math.min(isMain ? 240 : 180, Math.round(width / (isMain ? 7 : 8))),
    );
    const soundingString = Math.floor(time / 160) % Math.ceil(density / 5);
    const verticalSteps = Math.max(56, Math.min(140, Math.ceil(height / 8)));
    const surgeHue = (194 + Math.sin(time * .00017) * 55 + energy * 105 + 360) % 360;
    const glow = context.createRadialGradient(
      center + Math.sin(time * .00019) * width * .18,
      height * (.48 + Math.sin(time * .00013) * .1),
      1,
      center,
      height * .48,
      Math.max(width, height) * .8,
    );

    if (isMain) context.clearRect(0, 0, width, height);
    else {
      context.fillStyle = "#031522";
      context.fillRect(0, 0, width, height);
    }
    if (isMain) {
      glow.addColorStop(0, `hsla(${surgeHue}, 100%, 53%, ${.08 + energy * .2})`);
      glow.addColorStop(.4, `hsla(${(surgeHue + 72) % 360}, 95%, 42%, ${.035 + energy * .1})`);
    } else {
      glow.addColorStop(0, "rgba(54, 171, 238, .18)");
      glow.addColorStop(.46, "rgba(34, 128, 198, .07)");
    }
    glow.addColorStop(1, "rgba(3, 21, 34, 0)");
    context.fillStyle = glow;
    context.fillRect(0, 0, width, height);

    for (let line = 0; line < density; line += 1) {
      const progress = line / Math.max(1, density - 1);
      const side = progress * 2 - 1;
      const base = center + side * flowWidth * .5;
      const phase = line * .61;
      const edgeWeight = Math.max(.3, 1 - Math.abs(side) * .48);
      const amplitude = isMain
        ? 4 + energy * 4 + (line % 9) * .45
        : 10 + (line % 9) * 1.4;
      const frequency = isMain ? 2.2 + energy * .25 : 6.4;
      const hue = isMain
        ? (surgeHue + Math.sin(time * .0002 + progress * 14) * (35 + energy * 52) + line * .42 + 360) % 360
        : 196 + Math.sin(time * .00012 + line * .1) * 5 + progress * 8;

      context.beginPath();
      for (let step = 0; step <= verticalSteps; step += 1) {
        const y = (step / verticalSteps) * height;
        const depth = y / height;
        const wave = Math.sin(depth * frequency * Math.PI + time * (.00035 + energy * .00025) + phase) * amplitude;
        const eddy = Math.sin(depth * (isMain ? 6 + energy : 17) - time * .0008 + phase * 1.7) *
          (isMain ? .6 + energy * .7 : 2.4);
        const crossCurrent = isMain
          ? Math.sin(depth * 5 + time * .00032 + line * .09) * energy * 1.25
          : Math.sin(depth * 9 + time * .00055 + phase) * 2;
        const x = base + (wave + eddy + crossCurrent) * edgeWeight +
          currentParting(base, y, time, line);
        if (step === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }

      const highlight = line % (isMain ? 5 : 6) === 0;
      const lightness = isMain ? 59 + energy * 13 : 72 + (line % 4) * 2;
      const alpha = isMain
        ? (highlight ? .44 + energy * .38 : .16 + energy * .24)
        : (highlight ? .58 : .25);
      context.lineWidth = highlight ? (isMain ? 1.25 + energy * 1.1 : 1.1) : 1;
      context.strokeStyle = `hsla(${hue}, ${isMain ? 96 : 92}%, ${lightness}%, ${alpha})`;
      context.shadowBlur = highlight ? (isMain ? 8 + energy * 10 : 9) : 0;
      context.shadowColor = isMain
        ? `hsla(${hue}, 100%, 65%, ${.5 + energy * .4})`
        : "rgba(105, 202, 255, .9)";
      context.stroke();
      if (isMain && highlight && line === soundingString * 5) {
        playPianoNote(stringMotion, progress, hue);
      }
    }
    context.shadowBlur = 0;

    const particleCount = isMain ? 90 : 68;
    for (let i = 0; i < particleCount; i += 1) {
      const progress = (time * (isMain ? .000075 + energy * .00006 : .00007) + i * .071) % 1;
      const y = progress * (height + 24) - 12;
      const offset = Math.sin(progress * (isMain ? 15 + energy * 12 : 13) + i * 4.8) * flowWidth * .48;
      const x = center + offset;
      const pulse = .38 + .4 * Math.sin(time * .001 + i * 1.6) ** 2;
      const particleHue = isMain ? (surgeHue + i * 2.6) % 360 : 199;
      context.beginPath();
      context.arc(x, y, i % 7 === 0 ? 1.45 : .8, 0, Math.PI * 2);
      context.fillStyle = `hsla(${particleHue}, 100%, ${isMain ? 78 : 85}%, ${pulse})`;
      context.shadowColor = `hsla(${particleHue}, 100%, 70%, .9)`;
      context.shadowBlur = isMain ? 8 + energy * 12 : 8;
      context.fill();
    }
    context.shadowBlur = 0;
    drawPartingReveal(time);
  }

  function drawPartingReveal(time) {
    if (isMain || parts.size === 0) return;

    context.save();
    context.globalCompositeOperation = "destination-out";
    context.shadowColor = "rgba(0, 0, 0, 1)";

    for (const part of parts.values()) {
      const fade = partFade(part, time);
      if (fade <= 0) continue;

      const centerX = part.x * width;
      const centerY = part.y * height;
      const radiusX = Math.max(30, Math.min(62, width * .075));
      const radiusY = Math.max(55, Math.min(150, height * .11));
      const top = centerY - radiusY * 2;
      const bottom = centerY + radiusY * 3;
      const leftEdge = [];
      const rightEdge = [];
      const steps = 40;

      for (let step = 0; step <= steps; step += 1) {
        const progress = step / steps;
        const y = top + (bottom - top) * progress;
        const offsetY = y - centerY;
        const verticalFlow = offsetY < 0
          ? smoothStep((offsetY + radiusY * 2) / (radiusY * 2))
          : 1 - smoothStep(offsetY / (radiusY * 3));
        const wave = Math.sin(offsetY / radiusY * 1.6 + time * .002 + part.x * 8);
        const revealX = centerX + wave * radiusX * .12 * verticalFlow;
        const halfWidth = radiusX * (1.15 + Math.sin(time * .002 + progress * 10) * .08) * verticalFlow;
        leftEdge.push([revealX - halfWidth, y]);
        rightEdge.push([revealX + halfWidth, y]);
      }

      context.beginPath();
      leftEdge.forEach(([x, y], index) => {
        if (index === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });
      rightEdge.reverse().forEach(([x, y]) => context.lineTo(x, y));
      context.closePath();
      context.globalAlpha = fade;
      context.shadowBlur = Math.min(18, radiusX * .24);
      context.fillStyle = "#000";
      context.fill();
    }

    context.restore();
  }

  function drawPartRings(time) {
    for (const [contactId, part] of parts) {
      const fade = partFade(part, time);
      if (fade <= 0) continue;
      const x = part.x * width;
      const y = part.y * height;
      const hue = isMain ? (194 + energyHue(time) + part.x * 90) % 360 : 199;
      const avatar = avatarForContact(contactId);
      const held = part.releasedAt === null;
      for (let ring = 0; ring < 2; ring += 1) {
        const radius = held
          ? (avatar ? 31 : 13) + ring * (avatar ? 11 : 9) + Math.sin(time * .006) * 1.5
          : (avatar ? 31 : 13) + (time - part.releasedAt) * (.025 + ring * .012);
        context.beginPath();
        context.ellipse(x, y, radius * 1.4, radius * .42, 0, 0, Math.PI * 2);
        context.strokeStyle = `hsla(${hue}, 100%, 78%, ${fade * (.2 - ring * .075)})`;
        context.lineWidth = 1;
        context.stroke();
      }
      for (const side of [-1, 1]) {
        for (let spray = 0; spray < 3; spray += 1) {
          const sprayX = x + side * (19 + spray * 8 + Math.sin(time * .004 + spray) * 2);
          const sprayY = y + Math.cos(time * .005 + spray * 1.7) * (3 + spray * 2);
          context.beginPath();
          context.arc(sprayX, sprayY, Math.max(.5, (2 - spray * .35) * fade), 0, Math.PI * 2);
          context.fillStyle = `hsla(${hue}, 100%, 88%, ${fade * (.72 - spray * .13)})`;
          context.shadowColor = `hsla(${hue}, 100%, 70%, .9)`;
          context.shadowBlur = 9;
          context.fill();
        }
      }
      drawAvatarAt(avatar, x, y, fade, hue);
      context.shadowBlur = 0;
    }
  }

  function drawPlanetVisitors() {
    if (!isMain) return;

    const visitorsByPlanet = new Map();
    for (const [participantId, planetId] of participantLocations) {
      const avatar = participantAvatars.get(participantId);
      if (!avatar || !avatar.complete || avatar.naturalWidth === 0) continue;
      if (!visitorsByPlanet.has(planetId)) visitorsByPlanet.set(planetId, []);
      visitorsByPlanet.get(planetId).push([participantId, avatar]);
    }

    for (const [planetId, visitors] of visitorsByPlanet) {
      const planet = planetSceneElements.get(planetId);
      if (!planet) continue;
      const bounds = planet.getBoundingClientRect();
      const left = Math.max(0, bounds.left);
      const right = Math.min(width, bounds.right);
      const top = Math.max(0, bounds.top);
      const bottom = Math.min(height, bounds.bottom);
      const visibleWidth = right - left;
      const visibleHeight = bottom - top;
      if (visibleWidth <= 0 || visibleHeight <= 0) continue;

      visitors.sort(([first], [second]) => first.localeCompare(second));
      const columns = Math.max(1, Math.min(visitors.length, Math.floor(visibleWidth / 54)));
      const rows = Math.ceil(visitors.length / columns);
      const cellWidth = visibleWidth / columns;
      const cellHeight = visibleHeight / rows;
      const avatarSize = Math.max(18, Math.min(48, width * .035, cellWidth * .76, cellHeight * .76));

      visitors.forEach(([, avatar], index) => {
        const column = index % columns;
        const row = Math.floor(index / columns);
        const x = left + cellWidth * (column + .5);
        const y = top + cellHeight * (row + .5);
        const radius = avatarSize / 2;
        context.save();
        context.beginPath();
        context.arc(x, y, radius, 0, Math.PI * 2);
        context.fillStyle = "rgba(3, 14, 30, .78)";
        context.shadowColor = "rgba(168, 224, 255, .9)";
        context.shadowBlur = 12;
        context.fill();
        context.shadowBlur = 0;
        context.clip();
        context.drawImage(avatar, x - radius, y - radius, avatarSize, avatarSize);
        context.restore();

        context.beginPath();
        context.arc(x, y, radius, 0, Math.PI * 2);
        context.strokeStyle = "rgba(214, 242, 255, .92)";
        context.lineWidth = 1.5;
        context.stroke();
      });
    }
  }

  function energyHue(time) {
    return (Math.sin(time * .00017) * 55 + activity * 105 + 360) % 360;
  }

  function drawBursts(time) {
    if (isMain) return;
    for (let i = bursts.length - 1; i >= 0; i -= 1) {
      const burst = bursts[i];
      const age = time - burst.started;
      if (age > 1500) {
        bursts.splice(i, 1);
        continue;
      }
      const fade = 1 - age / 1500;
      for (const spark of burst.sparks) {
        const drift = age / 1000;
        const x = (spark.x + spark.dx * drift) * width;
        const y = (spark.y + spark.dy * drift) * height;
        drawStar(x, y, spark.size * (.65 + fade * .35), age * .001 + spark.phase, fade * spark.alpha, spark.color);
      }
    }
  }

  function drawStars(time, delta) {
    if (isMain) return;
    for (let i = floatingStars.length - 1; i >= 0; i -= 1) {
      const star = floatingStars[i];
      if (starDrag && starDrag.star === star) continue;
      if (star.incoming) {
        star.x += (star.targetX - star.x) * Math.min(1, delta * .0014);
        star.y += (star.targetY - star.y) * Math.min(1, delta * .0014);
        if (Math.abs(star.x - star.targetX) + Math.abs(star.y - star.targetY) < .008) {
          star.x = star.targetX;
          star.y = star.targetY;
          delete star.targetX;
          delete star.targetY;
          star.incoming = false;
        }
      } else {
        star.y -= star.speed * delta / height;
        star.x += Math.sin(time * .0006 + star.phase) * star.drift * delta / 16;
        if (star.y < -.025) {
          star.y = 1.025;
          star.x = random(.04, .96);
        }
      }
      const shimmer = .58 + Math.sin(time * .0015 + star.phase) * .2;
      drawStar(star.x * width, star.y * height, star.size, time * .00015 + star.phase, star.brightness * shimmer, `hsl(${star.hue} 84% 82%)`);
    }
  }

  function updateTransparentShapeFrame() {
    if (!shapeFrameContext || !shapeSource || shapeSource.readyState < 2) return false;
    if (shapeFrameTime === shapeSource.currentTime) return true;

    shapeFrameContext.drawImage(shapeSource, 0, 0, shapeFrameCanvas.width, shapeFrameCanvas.height);
    const imageData = shapeFrameContext.getImageData(0, 0, shapeFrameCanvas.width, shapeFrameCanvas.height);
    for (let i = 0; i < imageData.data.length; i += 4) {
      const brightness = Math.max(imageData.data[i], imageData.data[i + 1], imageData.data[i + 2]);
      const alpha = Math.max(0, Math.min(1, (brightness - 12) / 243));
      imageData.data[i + 3] = Math.round(alpha * 255);
      if (alpha === 0) {
        imageData.data[i] = 0;
        imageData.data[i + 1] = 0;
        imageData.data[i + 2] = 0;
      } else {
        imageData.data[i] = Math.min(255, Math.round(imageData.data[i] / alpha));
        imageData.data[i + 1] = Math.min(255, Math.round(imageData.data[i + 1] / alpha));
        imageData.data[i + 2] = Math.min(255, Math.round(imageData.data[i + 2] / alpha));
      }
    }
    shapeFrameContext.putImageData(imageData, 0, 0);
    shapeFrameTime = shapeSource.currentTime;
    return true;
  }

  function drawShapeTokens(time) {
    if (isMain || !updateTransparentShapeFrame()) return;

    context.save();
    context.globalCompositeOperation = "source-over";
    for (const button of shapeTokens) {
      const bounds = button.getBoundingClientRect();
      const morphStarted = shapeMorphs.get(button);
      const progress = morphStarted === undefined
        ? 0
        : Math.min(1, (time - morphStarted) / 820);
      const scale = 1 - progress * .88;
      const drawWidth = bounds.width * scale;
      const drawHeight = bounds.height * scale;
      context.globalAlpha = 1 - progress;
      context.drawImage(
        shapeFrameCanvas,
        bounds.left + (bounds.width - drawWidth) / 2,
        bounds.top + (bounds.height - drawHeight) / 2,
        drawWidth,
        drawHeight,
      );
    }
    context.restore();
  }

  function drawDraggedStar(time) {
    if (!isMain && starDrag) {
      drawStar(starDrag.x * width, starDrag.y * height, starDrag.star.size * 1.25, time * .001, 1, "#c8f2ff");
    }
  }

  function animate(time) {
    const delta = Math.min(40, time - (frame || time));
    frame = time;
    if (isMain) {
      const duration = 1700 + Math.min(activeParticipants(), 20) * 120;
      activity *= Math.exp(-delta / duration);
      stringMotion *= Math.exp(-delta / 120);
      updateAmbientAudio(time);
    } else if (pointer && pointer.hasPart && time - pointer.lastPart > 180) {
      sendPart(pointer, pointer.position);
    }
    updateParts(delta);
    context.clearRect(0, 0, width, height);
    if (!isMain && !isPlanetPage) drawWater(time);
    drawShapeTokens(time);
    drawStars(time, delta);
    drawPartRings(time);
    drawPlanetVisitors();
    drawBursts(time);
    drawDraggedStar(time);
    requestAnimationFrame(animate);
  }

  function connect() {
    const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
    const view = isMain ? "main" : "participant";
    socket = new WebSocket(`${scheme}//${window.location.host}/?view=${view}`);
    socket.addEventListener("open", () => {
      if (!isMain) {
        if (localAvatarData) send({ type: "avatar", data: localAvatarData });
        send({ type: "location", planetId: currentPlanetId });
      }
    });
    socket.addEventListener("close", () => window.setTimeout(connect, 1500));
    socket.addEventListener("error", () => socket.close());
    socket.addEventListener("message", (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      handleMessage(message);
    });
  }

  function send(message) {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
      return true;
    }
    return false;
  }

  function receivePart(contactId, x, y) {
    const now = performance.now();
    if (!parts.has(contactId) && parts.size >= 32) {
      parts.delete(parts.keys().next().value);
    }
    const part = parts.get(contactId);
    if (part) {
      part.targetX = x;
      part.targetY = y;
      part.updated = now;
      part.releasedAt = null;
    } else {
      parts.set(contactId, {
        x,
        y,
        targetX: x,
        targetY: y,
        updated: now,
        releasedAt: null,
      });
    }
  }

  function sendPart(activePointer, point) {
    activePointer.position = point;
    activePointer.hasPart = true;
    activePointer.lastPart = performance.now();
    receivePart(activePointer.contactId, point.x, point.y);
    send({
      type: "part",
      contactId: activePointer.contactId,
      x: point.x,
      y: point.y,
    });
  }

  function releasePart(contactId) {
    const part = parts.get(contactId);
    if (part && part.releasedAt === null) part.releasedAt = performance.now();
  }

  function receiveTrail(points) {
    stir(.01 + Math.min(points.length, 8) * .0015 + Math.min(activeParticipants(), 16) * .001);
    if (isMain) return;

    const sparks = [];
    for (const point of points) {
      for (let i = 0; i < 3; i += 1) {
        const angle = random(0, Math.PI * 2);
        const speed = random(.012, .075);
        sparks.push({
          x: point.x,
          y: point.y,
          dx: Math.cos(angle) * speed,
          dy: Math.sin(angle) * speed,
          size: random(4, 8),
          phase: random(0, Math.PI),
          alpha: random(.5, 1),
          color: Math.random() > .2 ? "#b9eaff" : "#e4f7ff",
        });
      }
    }
    bursts.push({ sparks, started: performance.now() });
    while (bursts.length > 18) bursts.shift();
  }

  function handleMessage(message) {
    if (message.type === "welcome") {
      clientId = message.id;
      participantCount = message.participants;
      return;
    }
    if (message.type === "avatar") {
      if (isMain) setParticipantAvatar(message.participantId, message.data);
      return;
    }
    if (message.type === "avatar-remove") {
      if (isMain && typeof message.participantId === "string") {
        participantAvatars.delete(message.participantId);
        participantLocations.delete(message.participantId);
      }
      return;
    }
    if (message.type === "location") {
      if (isMain && typeof message.participantId === "string") {
        if (Object.prototype.hasOwnProperty.call(planetDefinitions, message.planetId)) {
          participantLocations.set(message.participantId, message.planetId);
        } else if (message.planetId === null) {
          participantLocations.delete(message.participantId);
        }
      }
      return;
    }
    if (message.type === "location-remove") {
      if (isMain && typeof message.participantId === "string") {
        participantLocations.delete(message.participantId);
      }
      return;
    }
    if (message.type === "participants") {
      participantCount = message.count;
      return;
    }
    if (message.type === "part") {
      const previous = parts.get(message.contactId);
      const now = performance.now();
      const movement = previous
        ? Math.hypot(
          (message.x - previous.targetX) * width,
          (message.y - previous.targetY) * height,
        ) / Math.max(width, height)
        : 1;
      if (previous && movement > .0008) {
        const speed = movement * 1000 / Math.max(1, now - previous.updated);
        stringMotion = Math.max(stringMotion, Math.min(1, speed / .55));
      }
      receivePart(message.contactId, message.x, message.y);
      stir(previous ? Math.min(.035, movement * .55) : .14);
      return;
    }
    if (message.type === "part-end") {
      releasePart(message.contactId);
      return;
    }
    if (message.type === "trail") {
      receiveTrail(message.points);
      return;
    }
    if (message.type === "star-arrival" && !isMain) {
      const x = message.side === "left" ? 0 : message.side === "right" ? 1 : random(.08, .92);
      const y = message.side === "top" ? 0 : message.side === "bottom" ? 1 : random(.12, .88);
      const star = makeStar(x, y, { size: random(3, 5), hue: 207, incoming: true });
      star.targetX = random(.08, .92);
      star.targetY = random(.12, .88);
      floatingStars.push(star);
      return;
    }
    if (message.type === "transfer-result" && !isMain) {
      const transfer = transfers.get(message.transferId);
      if (!transfer) return;
      transfers.delete(message.transferId);
      if (message.sent) return;

      transfer.star.x = transfer.x;
      transfer.star.y = transfer.y;
      floatingStars.splice(Math.min(transfer.index, floatingStars.length), 0, transfer.star);
    }
  }

  function coordinates(event) {
    const bounds = canvas.getBoundingClientRect();
    return { x: (event.clientX - bounds.left) / bounds.width, y: (event.clientY - bounds.top) / bounds.height };
  }

  function getPlanetHitMask(image) {
    const source = image.currentSrc || image.src;
    if (planetHitMasks.has(source)) return planetHitMasks.get(source);
    if (!image.complete || image.naturalWidth === 0) return null;

    const maxDimension = 128;
    const scale = Math.min(maxDimension / image.naturalWidth, maxDimension / image.naturalHeight);
    const maskWidth = Math.max(1, Math.round(image.naturalWidth * scale));
    const maskHeight = Math.max(1, Math.round(image.naturalHeight * scale));
    const maskCanvas = document.createElement("canvas");
    maskCanvas.width = maskWidth;
    maskCanvas.height = maskHeight;
    const maskContext = maskCanvas.getContext("2d");
    if (!maskContext) {
      console.error("Could not create the planet hit-test canvas.");
      return null;
    }

    maskContext.drawImage(image, 0, 0, maskWidth, maskHeight);
    const pixels = maskContext.getImageData(0, 0, maskWidth, maskHeight).data;
    const alpha = new Uint8Array(maskWidth * maskHeight);
    for (let index = 0; index < alpha.length; index += 1) {
      alpha[index] = pixels[index * 4 + 3];
    }

    const mask = { width: maskWidth, height: maskHeight, alpha };
    planetHitMasks.set(source, mask);
    return mask;
  }

  function isPlanetArtworkAtPoint(image, x, y) {
    const bounds = image.getBoundingClientRect();
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return false;
    const mask = getPlanetHitMask(image);
    if (!mask) return false;
    const maskX = Math.min(mask.width - 1, Math.floor((x - bounds.left) / bounds.width * mask.width));
    const maskY = Math.min(mask.height - 1, Math.floor((y - bounds.top) / bounds.height * mask.height));
    return mask.alpha[maskY * mask.width + maskX] > 32;
  }

  function clearActivePlanetEntry() {
    if (!activePlanetEntryId) return;
    const button = planetEntryButtons.get(activePlanetEntryId);
    if (button) {
      button.classList.remove("is-revealed");
      button.disabled = true;
    }
    planetEntryPositions.delete(activePlanetEntryId);
    activePlanetEntryId = null;
    planetEntryLayer.setAttribute("aria-hidden", "true");
    planetNavigationHint.textContent = "Hover over or part the water above a planet, then tap Visit.";
  }

  function revealPlanetAtPoint(point, updatePosition = true) {
    if (isMain || isPlanetPage) return;
    const x = point.x * width;
    const y = point.y * height;
    const planet = [...planetSceneElements.entries()].reduce((nearest, candidate) => {
      const [, element] = candidate;
      const bounds = element.getBoundingClientRect();
      if (!isPlanetArtworkAtPoint(element, x, y)) return nearest;
      const distance = Math.hypot(x - (bounds.left + bounds.width / 2), y - (bounds.top + bounds.height / 2));
      return !nearest || distance < nearest.distance ? { candidate, distance } : nearest;
    }, null)?.candidate;
    if (!planet) {
      clearActivePlanetEntry();
      return;
    }

    const [planetId, element] = planet;
    const button = planetEntryButtons.get(planetId);
    if (!button) return;
    const isNewPlanet = activePlanetEntryId !== planetId;
    if (isNewPlanet) {
      clearActivePlanetEntry();
      activePlanetEntryId = planetId;
      button.disabled = false;
      button.classList.add("is-revealed");
      planetEntryLayer.removeAttribute("aria-hidden");
      planetNavigationHint.textContent = `${planetDefinitions[planetId].name} revealed. Tap it to visit.`;
    }
    if (isNewPlanet || updatePosition) {
      const bounds = element.getBoundingClientRect();
      const anchor = {
        x: (x - bounds.left) / bounds.width,
        y: (y - bounds.top) / bounds.height,
      };
      planetEntryPositions.set(planetId, anchor);
      positionPlanetEntry(planetId, anchor);
    }
  }

  function hoverPlanetEntry(event) {
    const characterCreatorOpen = characterCreator && !characterCreator.hidden &&
      !characterCreator.classList.contains("is-dismissed");
    if (pointer || event.pointerType === "touch" || characterCreatorOpen) return;
    revealPlanetAtPoint(coordinates(event), false);
  }

  function positionPlanetEntry(planetId, anchor) {
    const button = planetEntryButtons.get(planetId);
    const element = planetSceneElements.get(planetId);
    if (!button || !element) return;
    const bounds = element.getBoundingClientRect();
    const x = bounds.left + anchor.x * bounds.width;
    const y = bounds.top + anchor.y * bounds.height;
    const halfWidth = button.offsetWidth / width * 50;
    const halfHeight = button.offsetHeight / height * 50;
    button.style.left = `${Math.max(halfWidth, Math.min(100 - halfWidth, x / width * 100))}%`;
    button.style.top = `${Math.max(halfHeight, Math.min(100 - halfHeight, y / height * 100))}%`;
  }

  function findStar(point) {
    let nearest = null;
    let distance = Infinity;
    for (const star of floatingStars) {
      const dx = (point.x - star.x) * width;
      const dy = (point.y - star.y) * height;
      const current = Math.hypot(dx, dy);
      if (current < Math.max(14, star.size * 3.2) && current < distance) {
        nearest = star;
        distance = current;
      }
    }
    return nearest;
  }

  function startPointer(event) {
    if (isMain || isPlanetPage || (event.button !== undefined && event.button !== 0)) return;
    event.preventDefault();
    const point = coordinates(event);
    pointer = {
      id: event.pointerId,
      contactId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
      points: [point],
      position: point,
      lastPart: performance.now(),
      hasPart: false,
    };
    canvas.setPointerCapture(event.pointerId);
    revealPlanetAtPoint(point);
    const star = findStar(point);
    if (star) {
      starDrag = { star, x: point.x, y: point.y, startX: point.x, startY: point.y };
      return;
    }
    sendPart(pointer, point);
  }

  function movePointer(event) {
    if (!pointer || event.pointerId !== pointer.id) return;
    event.preventDefault();
    const point = coordinates(event);
    pointer.position = point;
    if (starDrag) {
      starDrag.x = point.x;
      starDrag.y = point.y;
      return;
    }
    revealPlanetAtPoint(point);
    const previous = pointer.points[pointer.points.length - 1];
    const distance = Math.hypot((point.x - previous.x) * width, (point.y - previous.y) * height);
    if (distance >= 12) {
      pointer.points.push(point);
      if (pointer.points.length > 24) pointer.points.shift();
    }
    if (performance.now() - pointer.lastPart > 45) {
      sendPart(pointer, point);
    }
    if (performance.now() - lastTrailSent >= 70 && pointer.points.length >= 2) {
      const points = pointer.points.slice(-8);
      receiveTrail(points);
      send({ type: "trail", points });
      pointer.points = [point];
      lastTrailSent = performance.now();
    }
  }

  function endPointer(event) {
    if (!pointer || event.pointerId !== pointer.id) return;
    const point = coordinates(event);
    if (pointer.hasPart) {
      releasePart(pointer.contactId);
      send({ type: "part-end", contactId: pointer.contactId });
    }
    if (!starDrag && pointer.points.length > 1) {
      const points = pointer.points.slice(-8);
      receiveTrail(points);
      send({ type: "trail", points });
    }
    if (starDrag) {
      const star = starDrag.star;
      const bounds = canvas.getBoundingClientRect();
      const outside = event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom;
      const moved = Math.hypot(point.x - starDrag.startX, point.y - starDrag.startY) > .035;
      if (outside && moved) {
        const transferId = `${clientId}-${Date.now()}-${Math.round(Math.random() * 1e6)}`;
        const side = point.x < 0 ? "left" : point.x > 1 ? "right" : point.y < 0 ? "top" : "bottom";
        if (send({ type: "star-transfer", transferId, side, x: star.x, y: star.y })) {
          const index = floatingStars.indexOf(star);
          if (index >= 0) floatingStars.splice(index, 1);
          transfers.set(transferId, { star, x: star.x, y: star.y, index });
          starDrag = null;
          pointer = null;
          return;
        }
      }
      star.x = Math.min(.98, Math.max(.02, point.x));
      star.y = Math.min(.98, Math.max(.02, point.y));
      starDrag = null;
    }
    pointer = null;
  }

  canvas.addEventListener("pointerdown", startPointer);
  canvas.addEventListener("pointermove", movePointer);
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  window.addEventListener("pointermove", hoverPlanetEntry);
  window.addEventListener("resize", resize);
  if (isPlanetPage) {
    const savedAvatar = readSavedAvatar();
    if (isAvatarDataUrl(savedAvatar)) setLocalAvatar(savedAvatar);
  }
  initializePlanetPage();
  initializeNorthwestTextDismissal();
  initializeNortheastTextDismissal();
  initializeSoutheastTextDismissal();
  initializeNortheastNaturePopups();
  initializeSoutheastPlanting();
  initializeNorthwestSorting();
  initializeCharacterCreator();
  if (isMain) {
    window.addEventListener("pointerdown", activateAudio);
    window.addEventListener("keydown", activateAudio);
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", resize);
  }
  resize();
  connect();
  requestAnimationFrame(animate);
})();
