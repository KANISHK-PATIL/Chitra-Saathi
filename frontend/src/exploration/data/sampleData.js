
export const sampleDiagram = {
  diagramId: "demo001",
  title: "Water Cycle",
  language: "en-IN",

  components: [
    {
      id: "c1",
      name: "Evaporation",
      description:
        "Water changes into water vapour due to heat from the Sun.",
      detailedDescription:
        "The Sun heats water bodies, causing liquid water to change into water vapour. This process is called evaporation.",
      sequence: 1,
      relatedComponents: ["c2"]
    },
    {
      id: "c2",
      name: "Condensation",
      description:
        "Water vapour cools and forms tiny water droplets.",
      detailedDescription:
        "Water vapour rises into the atmosphere, cools down and changes into tiny water droplets that form clouds.",
      sequence: 2,
      relatedComponents: ["c3"]
    },
    {
      id: "c3",
      name: "Precipitation",
      description:
        "Water falls from clouds as rain, snow or hail.",
      detailedDescription:
        "When water droplets in clouds become heavy, they fall towards the Earth's surface as rain, snow or hail.",
      sequence: 3,
      relatedComponents: ["c4"]
    },
    {
      id: "c4",
      name: "Collection",
      description:
        "Water collects in rivers, lakes and oceans.",
      detailedDescription:
        "Water collects in rivers, lakes and oceans, where the water cycle can begin again.",
      sequence: 4,
      relatedComponents: ["c1"]
    }
  ]
};
