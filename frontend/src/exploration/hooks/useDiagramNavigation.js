
import { useCallback, useMemo, useState } from "react";

import {
  getNextComponent,
  getPreviousComponent,
  findComponentById,
  getRelatedComponents,
  calculateProgress
} from "../utils/navigationUtils";

export default function useDiagramNavigation(components = []) {
  const [currentIndex, setCurrentIndex] = useState(0);

  const currentComponent = useMemo(
    () => components[currentIndex] || null,
    [components, currentIndex]
  );

  const nextComponent = useCallback(() => {
    setCurrentIndex(index =>
      getNextComponent(components, index)
    );
  }, [components]);

  const previousComponent = useCallback(() => {
    setCurrentIndex(index =>
      getPreviousComponent(components, index)
    );
  }, [components]);

  const selectComponent = useCallback((id) => {
    const index = components.findIndex(
      component => component.id === id
    );

    if (index !== -1) {
      setCurrentIndex(index);
    }
  }, [components]);

  const goToRelatedComponent = useCallback((id) => {
    const target = findComponentById(components, id);

    if (target) {
      selectComponent(target.id);
    }
  }, [components, selectComponent]);

  const relatedComponents = useMemo(
    () => getRelatedComponents(components, currentComponent),
    [components, currentComponent]
  );

  const progress = calculateProgress(
    currentIndex,
    components.length
  );

  return {
    currentIndex,
    currentComponent,
    relatedComponents,
    progress,
    nextComponent,
    previousComponent,
    selectComponent,
    goToRelatedComponent
  };
}
