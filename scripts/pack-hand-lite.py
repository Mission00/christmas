"""Add the Tasks preprocessing metadata to Google's MediaPipe Hands lite weights."""

import argparse
import io
import struct
import zipfile
from pathlib import Path


def u16(data, offset):
    return struct.unpack_from('<H', data, offset)[0]


def u32(data, offset):
    return struct.unpack_from('<I', data, offset)[0]


def field(data, table, index):
    vtable = table - struct.unpack_from('<i', data, table)[0]
    entry = 4 + 2 * index
    offset = u16(data, vtable + entry) if entry < u16(data, vtable) else 0
    return table + offset if offset else None


def target(data, offset):
    return offset + u32(data, offset) if offset is not None else None


def vector(data, location):
    if location is None:
        return []
    return [location + 4 + 4 * index for index in range(u32(data, location))]


def tables(data, table, index):
    return [target(data, entry) for entry in vector(data, target(data, field(data, table, index)))]


def byte_vector(data, location):
    return data[location + 4:location + 4 + u32(data, location)]


def tensor_shapes(data):
    graph, = tables(data, u32(data, 0), 2)
    tensors = tables(data, graph, 0)

    def signature(indices):
        result = []
        for entry in vector(data, target(data, field(data, graph, indices))):
            tensor = tensors[u32(data, entry)]
            shape = [u32(data, dimension) for dimension in vector(data, target(data, field(data, tensor, 0)))]
            type_field = field(data, tensor, 1)
            result.append((shape, data[type_field] if type_field is not None else 0))
        return result

    return signature(1), signature(2)


def metadata_bytes(reference):
    root = u32(reference, 0)
    for entry in tables(reference, root, 6):
        if byte_vector(reference, target(reference, field(reference, entry, 0))) == b'TFLITE_METADATA':
            index = field(reference, entry, 1)
            buffer = tables(reference, root, 4)[u32(reference, index) if index is not None else 0]
            return byte_vector(reference, target(reference, field(reference, buffer, 0)))
    raise ValueError('The source Tasks model has no preprocessing metadata.')


def add_metadata(lite, reference):
    if lite[4:8] != b'TFL3' or reference[4:8] != b'TFL3' or tensor_shapes(lite) != tensor_shapes(reference):
        raise ValueError('The source and lite model tensors must have the same input and output shapes and types.')

    # Prefix a new model root, buffers vector and metadata vector. The original
    # model remains byte-for-byte intact and its forward offsets stay valid.
    prefix = bytearray(b'\0\0\0\0TFL3')

    def reserve(length, align=4):
        prefix.extend(b'\0' * (-len(prefix) % align))
        start = len(prefix)
        prefix.extend(b'\0' * length)
        return start

    def write(offset, value):
        struct.pack_into('<I', prefix, offset, value)

    def link(offset, destination):
        if destination <= offset:
            raise ValueError('FlatBuffers references must point forward.')
        write(offset, destination - offset)

    def table(offsets, size):
        table_size = 4 + 2 * len(offsets)
        vtable = reserve(table_size, 2)
        struct.pack_into('<' + 'H' * (2 + len(offsets)), prefix, vtable, table_size, size, *offsets)
        start = reserve(size)
        write(start, start - vtable)
        return start

    def make_vector(length):
        start = reserve(4 + 4 * length)
        write(start, length)
        return start

    old_root = u32(lite, 0)
    old_fields = [field(lite, old_root, index) for index in range(8)]
    buffers = tables(lite, old_root, 4)
    old_metadata = tables(lite, old_root, 6)
    if any(byte_vector(lite, target(lite, field(lite, entry, 0))) == b'TFLITE_METADATA' for entry in old_metadata):
        raise ValueError('The lite model already contains Tasks metadata.')
    root = table([4 + 4 * index if index in (4, 6) or offset is not None else 0
                  for index, offset in enumerate(old_fields)], 36)
    write(0, root)
    if old_fields[0] is not None:
        write(root + 4, u32(lite, old_fields[0]))
    buffers_vector = make_vector(len(buffers) + 1)
    metadata_vector = make_vector(len(old_metadata) + 1)
    link(root + 20, buffers_vector)
    link(root + 28, metadata_vector)
    buffer = table([4], 8)
    entry = table([4, 8], 12)
    write(entry + 8, len(buffers))
    link(buffers_vector + 4 + 4 * len(buffers), buffer)
    link(metadata_vector + 4 + 4 * len(old_metadata), entry)

    name = b'TFLITE_METADATA'
    name_start = reserve(5 + len(name))
    write(name_start, len(name))
    prefix[name_start + 4:name_start + 4 + len(name)] = name
    link(entry + 4, name_start)

    data = metadata_bytes(reference)
    # TFLite declares 16-byte alignment for a Buffer's byte vector payload.
    prefix.extend(b'\0' * (-(len(prefix) + 4) % 16))
    data_start = reserve(4 + len(data))
    write(data_start, len(data))
    prefix[data_start + 4:data_start + 4 + len(data)] = data
    link(buffer + 4, data_start)

    original = reserve(0, 16)
    for index in (1, 2, 3, 5, 7):
        if old_fields[index] is not None:
            link(root + 4 + 4 * index, original + target(lite, old_fields[index]))
    for index, offset in enumerate(buffers):
        link(buffers_vector + 4 + 4 * index, original + offset)
    for index, offset in enumerate(old_metadata):
        link(metadata_vector + 4 + 4 * index, original + offset)

    result = io.BytesIO(bytes(prefix) + lite)
    with zipfile.ZipFile(io.BytesIO(reference)) as source_files, zipfile.ZipFile(result, 'a') as output_files:
        for name in source_files.namelist():
            output_files.writestr(zipfile.ZipInfo(name), source_files.read(name))
    return result.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('full_task', type=Path)
    parser.add_argument('lite_detector', type=Path)
    parser.add_argument('lite_landmarks', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    output = io.BytesIO()
    with zipfile.ZipFile(args.full_task) as reference, zipfile.ZipFile(output, 'w') as bundle:
        for key, path in [('hand_detector.tflite', args.lite_detector), ('hand_landmarks_detector.tflite', args.lite_landmarks)]:
            bundle.writestr(zipfile.ZipInfo(key), add_metadata(path.read_bytes(), reference.read(key)))
    args.output.write_bytes(output.getvalue())


if __name__ == '__main__':
    main()
