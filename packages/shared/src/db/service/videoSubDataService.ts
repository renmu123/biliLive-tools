import type VideoSubDataModel from "../model/videoSubData.js";
import type { BaseVideoSubData, VideoSubKey } from "../model/videoSubData.js";

export default class VideoSubDataService {
  private videoSubDataModel: VideoSubDataModel;

  constructor({ videoSubDataModel }: { videoSubDataModel: VideoSubDataModel }) {
    this.videoSubDataModel = videoSubDataModel;
  }

  add(options: BaseVideoSubData) {
    return this.videoSubDataModel.add(options);
  }

  addBaseline(key: VideoSubKey, videoIds: string[]) {
    return this.videoSubDataModel.insertMany(
      videoIds.map((videoId) => ({ ...key, videoId, completed: 0, retry: 0 })),
    );
  }

  list(options: VideoSubKey) {
    return this.videoSubDataModel.list(options);
  }

  getSummary(options: VideoSubKey) {
    return this.videoSubDataModel.getSummary(options);
  }

  delete(id: number) {
    return this.videoSubDataModel.deleteById(id);
  }
}
