import React from 'react';

import Mapbox from '@/services/mapbox';

type MapViewProps = React.ComponentProps<typeof Mapbox.MapView>;

export interface Map3DViewProps extends Omit<MapViewProps, 'surfaceView'> {
  /**
   * [Android] Renderiza el mapa en un TextureView (en lugar de GLSurfaceView).
   * OBLIGATORIO para poder capturar los cuadros del mapa en el video recap.
   * En @rnmapbox/maps 10.x equivale a `surfaceView={false}`.
   */
  textureView?: boolean;
}

export const Map3DView = React.forwardRef<Mapbox.MapView, Map3DViewProps>(function Map3DView(
  { textureView = true, children, ...props },
  ref,
) {
  return (
    <Mapbox.MapView ref={ref} {...props} surfaceView={!textureView}>
      {children}
    </Mapbox.MapView>
  );
});
