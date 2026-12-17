import cloudinary from "../config/cloudinary.js";

const uploadInsuranceDocumentToCloudinary = (
  fileBuffer,
  folder = "dopest-doc/insurance-documents",
) => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: "auto",
      },
      (error, result) => {
        if (error) {
          return reject(error);
        }

        resolve(result);
      },
    );

    uploadStream.end(fileBuffer);
  });
};

export default uploadInsuranceDocumentToCloudinary;
