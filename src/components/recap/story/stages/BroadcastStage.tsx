/** A monitor: a fine grid, its four corner marks and a slow pass of the channel's colour. */
export function BroadcastStage() {
  return (
    <>
      <div className="story-grid" />
      <div className="story-sweep story-loop" />
      <div className="story-monitor">
        <i />
        <i />
        <i />
        <i />
      </div>
    </>
  );
}
